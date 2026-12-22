import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
