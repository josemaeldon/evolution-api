import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('public branding resolves through the instance and selects only company name and logo', () => {
  const service = read('src/api/services/public-company-brand.service.ts');
  assert.match(service, /where: \{ id: instanceId \}/);
  assert.match(service, /Company: \{ select: \{ name: true, logo: true \} \}/);
  assert.match(service, /return instance\?\.Company \|\| null/);
});

test('company branding follows the requested instance and handles instances without a company', async () => {
  const source = stripTypeScriptTypes(read('src/api/services/public-company-brand.service.ts'));
  const { publicCompanyBrand } = await import(`data:text/javascript,${encodeURIComponent(source)}`);
  const calls = [];
  const repository = { instance: { findUnique: async (query) => {
    calls.push(query);
    return query.where.id === 'alpha'
      ? { Company: { name: 'Alfa', logo: 'logo-alfa' } }
      : query.where.id === 'beta'
        ? { Company: { name: 'Beta', logo: 'logo-beta' } }
        : { Company: null };
  } } };
  assert.deepEqual(await publicCompanyBrand(repository, 'alpha'), { name: 'Alfa', logo: 'logo-alfa' });
  assert.deepEqual(await publicCompanyBrand(repository, 'beta'), { name: 'Beta', logo: 'logo-beta' });
  assert.equal(await publicCompanyBrand(repository, 'legacy'), null);
  assert.deepEqual(calls.map((call) => call.where.id), ['alpha', 'beta', 'legacy']);
  for (const call of calls) assert.deepEqual(call.select, { Company: { select: { name: true, logo: true } } });
});

test('public routes expose branding only after validating the resource or signed token', () => {
  const form = read('src/api/routes/chat-form.router.ts');
  const portal = read('src/api/routes/portal.router.ts');
  const pix = read('src/api/routes/pix.router.ts');
  const formGet = form.split("this.router.get('/public/:inviteId'")[1].split("this.router.post('/public/:inviteId'")[0];
  assert.ok(formGet.indexOf("if (!form ||") < formGet.indexOf('companyBrand: await publicCompanyBrand'));
  assert.match(formGet, /publicCompanyBrand\(prismaRepository, form\.instanceId\)/);
  const portalGet = portal.split("this.router.get('/public/:portalId'")[1].split("this.router.get('/:instanceName'")[0];
  assert.ok(portalGet.indexOf('if (!portal)') < portalGet.indexOf('publicCompanyBrand'));
  assert.match(portalGet, /published: true/);
  assert.match(portalGet, /const \{ instanceId, \.\.\.publicPortal \} = portal/);
  const stored = pix.split("this.router.get('/:instanceId/:id'")[1].split("this.router.get('/:token'")[0];
  assert.ok(stored.indexOf('if (!payment)') < stored.indexOf('publicCompanyBrand'));
  const legacy = pix.split("this.router.get('/:token'")[1];
  assert.ok(legacy.indexOf('timingSafeEqual') < legacy.indexOf('publicCompanyBrand'));
});

test('form and payment use the company logo and the portal gives it priority', () => {
  const logo = read('evolution-manager-v2/src/components/public-company-logo.tsx');
  assert.match(logo, /brand\?\.logo \|\|/);
  assert.match(logo, /Logo de \$\{brand\.name\}/);
  assert.match(read('evolution-manager-v2/src/pages/PublicChatForm.tsx'), /<PublicCompanyLogo brand=\{form\?\.companyBrand\}/);
  assert.match(read('evolution-manager-v2/src/pages/PaymentPix.tsx'), /<PublicCompanyLogo brand=\{charge\?\.companyBrand\}/);
  assert.match(read('evolution-manager-v2/src/pages/PublicPortal.tsx'), /const logo = data\.companyBrand\?\.logo/);
  assert.match(read('evolution-manager-v2/src/pages/instance/Portal/index.tsx'), /companyBrand: data\?\.companyBrand/);
});
