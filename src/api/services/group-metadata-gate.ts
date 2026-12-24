// Limit background metadata queries per connection, including when Redis is disabled.
export function isGroupRateLimit(error: unknown): boolean {
  const e = error as { message?: string; data?: number; output?: { statusCode?: number }; statusCode?: number };
  return (
    Number(e?.data) === 429 ||
    e?.output?.statusCode === 429 ||
    e?.statusCode === 429 ||
    /rate-overlimit|too many requests/i.test(e?.message || '')
  );
}

export class GroupMetadataGate<T> {
  private pending = new Map<string, Promise<T | null>>();
  private cache = new Map<string, { at: number; data: T }>();
  private queue: Promise<unknown> = Promise.resolve();
  private nextAt = 0;
  private blockedUntil = 0;
  private cooldown = 30_000;
  private readonly gap: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  constructor(
    gap = 1000,
    now = Date.now,
    sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  ) {
    this.gap = gap;
    this.now = now;
    this.sleep = sleep;
  }

  cached(jid: string, maxAge = 3600_000): T | null {
    const item = this.cache.get(jid);
    return item && this.now() - item.at < maxAge ? item.data : null;
  }
  remember(jid: string, data: T, at = this.now()) {
    this.cache.delete(jid);
    this.cache.set(jid, { at, data });
    if (this.cache.size > 2000) this.cache.delete(this.cache.keys().next().value!);
  }
  request(
    jid: string,
    fetch: () => Promise<T>,
    onLimit: (ms: number) => void,
    onError: (error: unknown) => void,
  ): Promise<T | null> {
    const existing = this.pending.get(jid);
    if (existing) return existing;
    const recent = this.cached(jid, 30_000);
    if (recent) return Promise.resolve(recent);
    if (this.now() < this.blockedUntil || this.pending.size >= 10) return Promise.resolve(null);
    const task = this.queue
      .then(async () => {
        if (this.now() < this.blockedUntil) return null;
        if (this.nextAt > this.now()) await this.sleep(this.nextAt - this.now());
        if (this.now() < this.blockedUntil) return null;
        this.nextAt = this.now() + this.gap;
        try {
          const data = await fetch();
          this.remember(jid, data);
          this.cooldown = 30_000;
          return data;
        } catch (error) {
          if (isGroupRateLimit(error)) {
            this.cooldown = Math.min(this.cooldown * 2, 300_000);
            this.blockedUntil = this.now() + this.cooldown;
            onLimit(this.cooldown);
          } else onError(error);
          return null;
        }
      })
      .finally(() => this.pending.delete(jid));
    this.pending.set(jid, task);
    this.queue = task.catch(() => undefined);
    return task;
  }
}
