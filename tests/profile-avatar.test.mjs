import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const { normalizeAvatarJid, trustedAvatarUrl, avatarContentType, downloadAvatar, ProfileAvatarCache, loadProfileAvatar } =
  await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('src/api/services/profile-avatar.service.ts'))).toString('base64'));
const jpeg = Buffer.from([255, 216, 255, 224, 1, 2, 3, 255, 217]);
const image = { body: jpeg, contentType: 'image/jpeg' };

test('profile lookup accepts canonical contacts, LIDs and groups but no arbitrary URLs', () => {
  assert.equal(normalizeAvatarJid('5511999999999:2@s.whatsapp.net'), '5511999999999@s.whatsapp.net');
  assert.equal(normalizeAvatarJid('1234:1@hosted.lid'), '1234@lid');
  assert.equal(normalizeAvatarJid('123456789-123456@g.us'), '123456789-123456@g.us');
  for (const bad of ['https://example.org/x', 'status@broadcast', 'x@s.whatsapp.net', {}, null, '1234@lid\n']) {
    assert.equal(normalizeAvatarJid(bad), null);
  }
});

test('expired, untrusted, credentialed and non-HTTPS CDN URLs are never downloaded', async () => {
  const now = Date.parse('2026-12-21T00:00:00Z');
  const expired = 'https://pps.whatsapp.net/v/t61.24694-24/photo.jpg?oe=' + Math.floor(now / 1000 - 1).toString(16);
  assert.equal(trustedAvatarUrl(expired, now), null);
  assert.ok(trustedAvatarUrl('https://pps.whatsapp.net/v/photo.jpg'));
  assert.ok(trustedAvatarUrl('https://scontent.example.fbcdn.net/photo.jpg'));
  for (const bad of ['http://pps.whatsapp.net/a', 'https://pps.whatsapp.net.evil.test/a', 'https://user@pps.whatsapp.net/a',
    'https://127.0.0.1/a', 'https://pps.whatsapp.net:1234/a', 'https://evil.test/a']) {
    assert.equal(trustedAvatarUrl(bad), null);
    assert.equal(await downloadAvatar(bad, () => { throw new Error('must not fetch'); }), null);
  }
  let fetched = false;
  assert.equal(await downloadAvatar('https://pps.whatsapp.net/a?oe=00000001', async () => { fetched = true; }), null);
  assert.equal(fetched, false);
});

test('CDN downloads forbid redirects, reject non-images and enforce the byte limit', async () => {
  assert.equal(avatarContentType(jpeg), 'image/jpeg');
  assert.equal(avatarContentType(Buffer.from('<svg/>')), null);
  const url = 'https://pps.whatsapp.net/photo.jpg';
  const result = await downloadAvatar(url, async (input, options) => {
    assert.equal(input.hostname, 'pps.whatsapp.net');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal);
    return new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } });
  });
  assert.deepEqual(result, image);
  assert.equal(await downloadAvatar(url, async () => new Response(null, { status: 403 })), null);
  assert.equal(await downloadAvatar(url, async () => new Response('<html>Denied</html>')), null);
  assert.equal(await downloadAvatar(url, async () => new Response(Buffer.alloc(512 * 1024 + 1))), null);
  assert.equal(await downloadAvatar(url, async () => new Response(jpeg, { headers: { 'content-length': '999999' } })), null);
});

test('a cached signed URL returning 403 is refreshed once and only verified replacement is persisted', async () => {
  let refreshes = 0;
  const requested = [], persisted = [];
  const result = await loadProfileAvatar('old', async () => { refreshes++; return 'fresh'; }, async url => persisted.push(url),
    async url => { requested.push(url); return url === 'fresh' ? image : null; });
  assert.deepEqual(result, image);
  assert.deepEqual(requested, ['old', 'fresh']);
  assert.deepEqual(persisted, ['fresh']);
  assert.equal(refreshes, 1);
  await loadProfileAvatar('fresh', async () => { throw new Error('no refresh needed'); }, async () => {}, async () => image);
  assert.equal(await loadProfileAvatar('old', async () => 'missing', async () => { throw new Error('must not persist'); }, async () => null), null);
});

test('avatar cache deduplicates concurrent requests, isolates instances and negative-caches missing images', async () => {
  let now = 0, loads = 0;
  const cache = new ProfileAvatarCache(() => now);
  const load = async () => { loads++; return image; };
  const avatars = await Promise.all(Array.from({ length: 10 }, () => cache.get('instance-A|jid', load)));
  assert.equal(loads, 1);
  assert.deepEqual(avatars[0], image);
  await cache.get('instance-B|jid', load);
  assert.equal(loads, 2);
  await cache.get('instance-A|missing', async () => { loads++; return null; });
  await cache.get('instance-A|missing', load);
  assert.equal(loads, 3);
  now += 3 * 60_000 + 1;
  await cache.get('instance-A|missing', load);
  assert.equal(loads, 4);
  await cache.get('instance-A|jid', load);
  assert.equal(loads, 4);
});

test('all chat and contact avatars use the authenticated image route instead of expired direct URLs', () => {
  const component = read('evolution-manager-v2/src/components/profile-avatar-image.tsx');
  assert.match(component, /IntersectionObserver/);
  assert.match(component, /fetchProfilePictureImage/);
  assert.match(component, /URL\.revokeObjectURL/);
  assert.match(component, /retry: false/);
  assert.match(read('evolution-manager-v2/src/pages/instance/Chat/messages.tsx'),/alt=\{headerName \|\| "Foto do contato"\}/);
  for (const page of ['Chat/index.tsx', 'Chat/messages.tsx', 'Contacts/index.tsx']) {
    const source = read('evolution-manager-v2/src/pages/instance/' + page);
    assert.match(source, /ProfileAvatarImage/);
    assert.doesNotMatch(source, /<AvatarImage\b/);
  }
  const route = read('src/api/routes/chat.router.ts');
  assert.match(route, /routerPath\('fetchProfilePictureImage'\), \.\.\.guards/);
  assert.match(route, /remoteJid_instanceId/);
  assert.match(route, /private, no-store/);
  assert.match(read('src/api/guards/auth.guard.ts'), /'fetchProfilePictureImage'/);
});

test('avatar cache limits concurrent downloads even for many distinct contacts', async () => {
  const cache = new ProfileAvatarCache();
  let active = 0, peak = 0;
  await Promise.all(Array.from({ length: 20 }, (_, i) => cache.get('i|' + i, async () => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return image;
  })));
  assert.equal(peak, 4);
});
