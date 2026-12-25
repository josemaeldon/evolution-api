import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('form invites retain their authenticated sender and notices are sender scoped', () => {
  const route = read('src/api/routes/chat-form.router.ts');
  assert.match(route, /getManagerPrincipal\(req\)/);
  assert.match(route, /senderUserId: principal\?\.userId \|\| null/);
  assert.match(route, /where: \{ senderUserId: principal\.userId, form: \{ instanceId: instance\.id \}/);
  assert.match(route, /formTitle: invite\.form\.title/);
  const notifications = route.split("this.router.get('/:instanceName/notifications'")[1].split("this.router.post('/:instanceName'")[0];
  assert.doesNotMatch(notifications, /answers/);
});

test('a private completion notice links to the selected reusable form', () => {
  const ui = read('evolution-manager-v2/src/components/chat-form-notifications.tsx');
  const page = read('evolution-manager-v2/src/pages/instance/ChatForms/index.tsx');
  assert.match(ui, /refetchInterval: 15000/);
  assert.match(ui, /chat-form-submission-notified:/);
  assert.match(ui, /\?formId=/);
  assert.match(page, /searchParams\.get\("formId"\)/);
});

test('both database providers persist the invite sender relationship', () => {
  for (const provider of ['postgresql', 'psql_bouncer']) {
    const schema = read(`prisma/${provider}-schema.prisma`);
    const migration = read(`prisma/${provider}-migrations/20261222190000_chat_form_invite_sender/migration.sql`);
    assert.match(schema, /senderUserId String\?/);
    assert.match(schema, /sentChatFormInvites ChatFormInvite\[\]/);
    assert.match(migration, /ChatFormInvite_senderUserId_fkey/);
    assert.match(migration, /ON DELETE SET NULL/);
  }
});

test('form links retain opaque tokens with readable slugs and distinct response modes', () => {
  const route = read('src/api/routes/chat-form.router.ts');
  const publicPage = read('evolution-manager-v2/src/pages/PublicChatForm.tsx');
  const composer = read('evolution-manager-v2/src/components/chat-interactive-composer.tsx');
  assert.match(route, /const slug =/);
  assert.match(route, /formToken =/);
  assert.match(route, /mode === 'permanent'/);
  assert.match(route, /chatFormSubmission\.create/);
  assert.match(publicPage, /submissionKey/);
  assert.match(composer, /selectedForm\?\.mode === "permanent"/);
});

test('form PDF scheduling, header, contribution and QR are persisted and exposed', () => {
  const route = read('src/api/routes/chat-form.router.ts');
  const worker = read('src/api/services/chat-form-pdf.service.ts');
  const page = read('evolution-manager-v2/src/pages/instance/ChatForms/index.tsx');
  for (const provider of ['postgresql', 'psql_bouncer']) {
    const schema = read(`prisma/${provider}-schema.prisma`);
    const migration = read(`prisma/${provider}-migrations/20261225000000_chat_form_features/migration.sql`);
    for (const name of ['ChatFormHeader', 'ChatFormPdfSchedule', 'publicToken', 'paymentId']) {
      assert.match(schema, new RegExp(name));
      assert.match(migration, new RegExp(name));
    }
  }
  assert.match(route, /renderChatFormPdf\(form\)/);
  assert.match(route, /createSicoobCharge\(/);
  assert.match(worker, /status: 'uncertain'/);
  assert.match(page, /Configurar Cabeçalho/);
  assert.match(page, /<QRCode value=\{sharingUrl\}/);
  assert.match(page, /downloadQr/);
});

test('PDF renderer produces a document with category sections and two logos', async () => {
  const source = read('src/api/services/chat-form-pdf.logic.ts');
  const javascript = stripTypeScriptTypes(source).replace("from 'pdfkit'", `from '${import.meta.resolve('pdfkit')}'`);
  const { createChatFormPdf } = await import(`data:text/javascript,${encodeURIComponent(javascript)}`);
  const logo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/Z9kAAAAASUVORK5CYII=';
  const pdf = await createChatFormPdf(
    { id: 'fixture', instanceId: 'instance', title: 'Formulário de teste', description: null, fields: [
      { id: 'category', label: 'Categoria', type: 'select', options: ['A', 'B'] },
      { id: 'name', label: 'Nome', type: 'text' },
    ] },
    { organization: 'Organização', leftLogo: logo, rightLogo: logo },
    [{ submission: { answers: { category: 'A', name: 'Pessoa de teste' } } }],
  );
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(pdf.length > 1500);
  const withoutLogos = await createChatFormPdf(
    { id: 'fixture', instanceId: 'instance', title: 'Formulário de teste', description: null, fields: [
      { id: 'category', label: 'Categoria', type: 'select', options: ['A', 'B'] },
      { id: 'name', label: 'Nome', type: 'text' },
    ] },
    { organization: 'Organização' },
    [{ submission: { answers: { category: 'A', name: 'Pessoa de teste' } } }],
  );
  assert.ok(pdf.length > withoutLogos.length, 'Two logos must be embedded in the PDF');
});
