// Profile image downloads use only URLs returned by the authenticated instance.
// Never use browser-provided URLs as fetch targets.
const MAX_IMAGE_BYTES = 512 * 1024;
const MAX_CACHE_BYTES = 24 * 1024 * 1024;
const MAX_ENTRIES = 1500;
const POSITIVE_TTL = 20 * 60_000;
const NEGATIVE_TTL = 3 * 60_000;
type ProfileImage = { body: Buffer; contentType: string };

export function normalizeAvatarJid(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 100) return null;
  const jid = value.replace(/:\d+(?=@)/, '');
  if (/^\d{1,20}@(lid|s\.whatsapp\.net|hosted|hosted\.lid)$/.test(jid))
    return jid.replace(/@hosted\.lid$/, '@lid').replace(/@hosted$/, '@s.whatsapp.net');
  if (/^\d{1,24}(?:-\d{1,24})?@g\.us$/.test(jid)) return jid;
  return null;
}

export function trustedAvatarUrl(value: unknown, now = Date.now()): URL | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    const host = url.hostname;
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    if (!['whatsapp.net', 'fbcdn.net', 'fbsbx.com'].some((domain) => host === domain || host.endsWith('.' + domain)))
      return null;
    // Meta signed CDN URLs commonly use hexadecimal epoch expiration.
    const expiration = url.searchParams.get('oe');
    if (expiration && /^[0-9a-f]{8}$/i.test(expiration) && parseInt(expiration, 16) * 1000 <= now) return null;
    return url;
  } catch {
    return null;
  }
}

export function avatarContentType(bytes: Buffer): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    return 'image/png';
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
    return 'image/webp';
  if (bytes.length >= 6 && ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))) return 'image/gif';
  return null;
}

export async function downloadAvatar(value: unknown, request = fetch): Promise<ProfileImage | null> {
  const url = trustedAvatarUrl(value);
  if (!url) return null;
  try {
    const res = await request(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: { accept: 'image/jpeg,image/png,image/webp,image/gif' },
    });
    if (!res.ok || !res.body || Number(res.headers.get('content-length') || 0) > MAX_IMAGE_BYTES) {
      await res.body?.cancel().catch(() => undefined);
      return null;
    }
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.byteLength;
        if (size > MAX_IMAGE_BYTES) {
          await reader.cancel();
          return null;
        }
        chunks.push(part.value);
      }
    } finally {
      reader.releaseLock();
    }
    const body = Buffer.concat(chunks, size);
    const contentType = avatarContentType(body);
    return contentType ? { body, contentType } : null;
  } catch {
    return null;
  }
}

// Single-flight, bounded memory and concurrency, with negative caching.
export class ProfileAvatarCache {
  private cache = new Map<string, { image: ProfileImage | null; expires: number }>();
  private pending = new Map<string, Promise<ProfileImage | null>>();
  private waiters: (() => void)[] = [];
  private active = 0;
  private bytes = 0;
  private now: () => number;

  constructor(now = Date.now) {
    this.now = now;
  }

  async get(key: string, load: () => Promise<ProfileImage | null>): Promise<ProfileImage | null> {
    const hit = this.cache.get(key);
    if (hit && hit.expires > this.now()) {
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit.image;
    }
    if (hit) this.remove(key);
    const existing = this.pending.get(key);
    if (existing) return existing;
    if (this.pending.size >= 32) return null;
    const task = this.run(load)
      .then((image) => {
        this.cache.set(key, { image, expires: this.now() + (image ? POSITIVE_TTL : NEGATIVE_TTL) });
        this.bytes += image?.body.length || 0;
        while (this.cache.size > MAX_ENTRIES || this.bytes > MAX_CACHE_BYTES)
          this.remove(this.cache.keys().next().value!);
        return image;
      })
      .finally(() => this.pending.delete(key));
    this.pending.set(key, task);
    return task;
  }

  private remove(key: string) {
    this.bytes -= this.cache.get(key)?.image?.body.length || 0;
    this.cache.delete(key);
  }

  private async run(load: () => Promise<ProfileImage | null>) {
    if (this.active >= 4) await new Promise<void>((resolve) => this.waiters.push(resolve));
    else this.active++;
    try {
      return await load();
    } catch {
      return null;
    } finally {
      const next = this.waiters.shift();
      if (next) next();
      else this.active--;
    }
  }
}

export const profileAvatarCache = new ProfileAvatarCache();
const refreshTails = new Map<string, Promise<void>>();
// Avoid simultaneous profile metadata requests on the same WhatsApp socket.
export async function refreshAvatarUrl(instanceId: string, refresh: () => Promise<unknown>): Promise<unknown> {
  const previous = refreshTails.get(instanceId) || Promise.resolve();
  const result = previous.then(refresh);
  const tail = result
    .then(
      () => undefined,
      () => undefined,
    )
    .then(() => new Promise<void>((resolve) => setTimeout(resolve, 1000)));
  refreshTails.set(instanceId, tail);
  void tail.then(() => {
    if (refreshTails.get(instanceId) === tail) refreshTails.delete(instanceId);
  });
  return result;
}

export async function loadProfileAvatar(
  storedUrl: unknown,
  refresh: () => Promise<unknown>,
  downloaded: (url: string) => Promise<unknown>,
  download = downloadAvatar,
): Promise<ProfileImage | null> {
  const cached = await download(storedUrl);
  if (cached) return cached;
  const freshUrl = await refresh();
  const fresh = await download(freshUrl);
  if (fresh && typeof freshUrl === 'string') {
    try {
      await downloaded(freshUrl);
    } catch {
      /* Image delivery does not depend on persistence. */
    }
  }
  return fresh;
}
