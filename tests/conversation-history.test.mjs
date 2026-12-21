import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { EventEmitter } from 'node:events';
import test from 'node:test';
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const moduleUrl = source => 'data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(source)).toString('base64');
const logic = await import(moduleUrl(read('src/api/services/conversation-history.logic.ts')));
const callLogic = moduleUrl(read('src/api/services/cloudbr-call.logic.ts'));
const service = await import(moduleUrl(read('src/api/services/cloudbr-call.service.ts')
  .replace("import { Server, type Socket } from 'socket.io';", "const Server = class {}; type Socket = any;")
  .replace("'./cloudbr-call.logic'", JSON.stringify(callLogic))));
const tick = () => new Promise(resolve => setImmediate(resolve));

test('private notes use authenticated identity and tenant, not a client-supplied creator', () => {
  const a = logic.conversationActor('a', 'ignored');
  const b = logic.conversationActor('b', 'ignored');
  assert.notEqual(a, b);
  assert.equal(logic.conversationActor(undefined, undefined), null);
  assert.ok(!logic.conversationActor(undefined, 'secret').includes('secret'));
  const jid = '123456789@s.whatsapp.net';
  const where = logic.conversationWhere('instance-1', jid, a);
  assert.deepEqual(where, { instanceId: 'instance-1', AND: [
    { OR: [{ remoteJid: jid }, { aliases: { has: jid } }] },
    { OR: [{ kind: 'call' }, { kind: 'note', ownerKey: a }] },
  ] });
  assert.notDeepEqual(where, logic.conversationWhere('instance-1', jid, b));
  assert.notDeepEqual(where, logic.conversationWhere('instance-2', jid, a));
  assert.equal(logic.normalizeNote('   '), null);
  assert.equal(logic.normalizeNote('a'.repeat(10001)), null);
  assert.equal(logic.normalizeNote('  private\ntext  '), 'private\ntext');
  const route = read('src/api/routes/chat.router.ts');
  const block = route.slice(route.indexOf(".get(this.routerPath('conversationHistory')"), route.indexOf(".get(this.routerPath('quickMessages')"));
  assert.match(block, /conversationHistory'\), authGuard.apikey/);
  assert.match(block, /conversationNote'\), authGuard.apikey/);
  assert.match(block, /kind: 'note', ownerKey: access.actor/);
  assert.doesNotMatch(block, /sendMessage|webhook|req\.body\?\.ownerKey/);
  assert.match(block, /private, no-store/);
});

test('call history records incoming rejection, acceptance, end and outgoing call without duplicate identities', async () => {
  const snapshots = [];
  const manager = new EventEmitter();
  manager.destroy = () => {};
  const statuses = { Active: 'active', Ringing: 'ringing', Connecting: 'connecting', Ended: 'ended' };
  const sock = {ev: new EventEmitter()};
  const makeCall = () => {
    const call = new EventEmitter();
    call.status = 'connecting';
    call.hangup = () => {};
    return call;
  };
  manager.place = async () => makeCall();
  service.attachCloudbrCalls('history-test', sock, { createCallManager: () => manager, CallStatus: statuses },
    () => {}, async snapshot => { snapshots.push(snapshot); });
  sock.ev.emit('connection.update', { connection: 'open' });
  const caller = '5591999999999@s.whatsapp.net';
  const call = makeCall();
  const offer = { id: 'remote1', caller, isVideo: true, accept: async () => call, reject: async () => {} };
  manager.emit('incoming', offer);
  const first = service.cloudbrCallStatus('history-test', 'a').calls[0].id;
  await service.acceptCloudbrCall('history-test', 'a', first);
  call.status = 'active'; call.emit('stateChange');
  service.endCloudbrCall('history-test', 'a', first);
  service.endCloudbrCall('history-test', 'a', first);
  manager.emit('incoming', { ...offer, id: 'remote2' });
  const second = service.cloudbrCallStatus('history-test', 'a').calls[0].id;
  service.endCloudbrCall('history-test', 'a', second);
  const outgoing = await service.placeCloudbrCall('history-test','a',caller,false);
  service.endCloudbrCall('history-test','a',outgoing.id);
  await tick();
  const firstRows = snapshots.filter(s => s.id === first);
  assert.equal(firstRows[0].status,'ringing');
  assert.ok(firstRows.some(s => s.status === 'accepted'));
  assert.equal(firstRows.at(-1).status,'ended');
  assert.ok(firstRows.at(-1).acceptedAt && firstRows.at(-1).endedAt);
  assert.equal(firstRows.filter(s => s.status === 'ended').length,1);
  assert.equal(snapshots.filter(s => s.id === second).at(-1).status,'declined');
  const outgoingRows = snapshots.filter(s => s.id === outgoing.id);
  assert.equal(outgoingRows[0].status,'offering');
  assert.equal(outgoingRows.at(-1).status,'unanswered');
  assert.equal(outgoingRows[0].direction,'outgoing');
  assert.equal(firstRows[0].video,true);
  sock.ev.emit('connection.update',{connection:'close'});
});

test('migration is identical for supported providers and call writes are upserts, not WhatsApp messages', () => {
  const name = '20261221020000_conversation_timeline/migration.sql';
  assert.equal(read('prisma/postgresql-migrations/' + name), read('prisma/psql_bouncer-migrations/' + name));
  assert.match(read('src/api/services/conversation-history.service.ts'), /managerConversationEntry\.upsert/);
  assert.match(read('src/api/services/conversation-history.service.ts'), /instanceId_callId/);
  const ui = read('evolution-manager-v2/src/pages/instance/Chat/conversation-timeline.tsx');
  assert.match(ui, /Anotação privada ·/);
  assert.match(ui, /apiGlobal\.post\(`\/chat\/conversationNote/);
  assert.doesNotMatch(ui, /\/message\/send|useSendMessage/);
});


test('note access permits admins of the same company but never normal agents or foreign company notes', () => {
  const a = logic.noteAccess('alice', 'user', 'company-a');
  const admin = logic.noteAccess('admin-a', 'admin', 'company-a');
  const other = logic.noteAccess('admin-b', 'admin', 'company-b');
  const global = logic.noteAccess(undefined, undefined, undefined, 'secret');
  const jid = '123456789@s.whatsapp.net';
  const row = { id: 'note', instanceId: 'instance', remoteJid: jid, kind: 'note', ownerKey: a.actor, noteCompanyId: 'company-a' };
  const matches = (record, filter) => Object.entries(filter).every(([key, value]) => record[key] === value);
  assert.equal(logic.noteAccess(undefined, 'admin', 'company-a'), null);
  assert.equal(logic.noteAccess('alice', 'admin', undefined), null);
  assert.equal(logic.noteAccess('alice', 'unknown', 'company-a'), null);
  assert.ok(matches(row, logic.privateNoteWhere('instance', jid, 'note', a)));
  assert.ok(matches(row, logic.privateNoteWhere('instance', jid, 'note', admin)));
  assert.ok(matches(row, logic.privateNoteWhere('instance', jid, 'note', global)));
  assert.ok(!matches(row, logic.privateNoteWhere('instance', jid, 'note', other)));
  assert.ok(!matches(row, logic.privateNoteWhere('instance', jid, 'note', logic.noteAccess('bob', 'user', 'company-a'))));
  assert.ok(!matches(row, logic.privateNoteWhere('wrong-instance', jid, 'note', admin)));
  assert.ok(!matches(row, logic.privateNoteWhere('instance', 'other-jid', 'note', admin)));
  assert.ok(!matches({...row, kind:'call'}, logic.privateNoteWhere('instance', jid, 'note', global)));
  assert.deepEqual(logic.conversationWhere('instance', jid, admin.actor, admin).AND[1].OR[1], {kind:'note',noteCompanyId:'company-a'});
  assert.deepEqual(logic.conversationWhere('instance', jid, a.actor, a).AND[1].OR[1], {kind:'note',noteCompanyId:'company-a',ownerKey:a.actor});
  const route = read('src/api/routes/chat.router.ts');
  const patch = route.slice(route.indexOf(".patch('/conversationNote/"),route.indexOf(".get(this.routerPath('quickMessages')"));
  assert.match(patch,/managerConversationEntry\.updateMany/);
  assert.match(patch,/managerConversationEntry\.deleteMany/);
  assert.equal((patch.match(/where: privateNoteWhere/g)||[]).length,2);
  assert.doesNotMatch(patch,/req\.body\??\.ownerKey|req\.body\??\.role|sendMessage/);
  const migration = '20261221040000_manage_private_notes/migration.sql';
  assert.equal(read('prisma/postgresql-migrations/'+migration), read('prisma/psql_bouncer-migrations/'+migration));
  assert.match(read('prisma/postgresql-migrations/'+migration), /noteCompanyId.*u\."companyId"/);
});

test('private note formatting shares the chat formatter and supports all textual styles', async () => {
  const {formatTextSelection} = await import(moduleUrl(read('evolution-manager-v2/src/pages/instance/Chat/whatsapp-formatting.ts')));
  for (const [format, expected] of Object.entries({bold:'*texto*',italic:'_texto_',strike:'~texto~',monospace:'```texto```',inlineCode:'`texto`',quote:'> texto',bullet:'- texto',numbered:'1. texto'})) {
    const result = formatTextSelection('texto',0,5,format);
    assert.equal(result.next,expected);
    assert.equal(result.next.slice(result.selectionStart,result.selectionEnd),'texto');
  }
  assert.equal(formatTextSelection('a\nb',0,3,'numbered').next,'1. a\n2. b');
  const ui=read('evolution-manager-v2/src/pages/instance/Chat/conversation-timeline.tsx');
  assert.match(ui,/NoteEditor body=/);
  assert.match(ui,/WhatsAppFormattedText/);
  assert.match(ui,/apiGlobal\.patch/);
  assert.match(ui,/apiGlobal\.delete/);
  assert.match(ui,/Excluir anotação privada/);
  assert.match(read('evolution-manager-v2/src/pages/instance/Chat/messages.tsx'), /from "\.\/whatsapp-formatting"/);
  assert.doesNotMatch(ui,/useSendMessage|useSendMedia|sendPresence/);
});
