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
  assert.match(block, /kind: 'note',\s*ownerKey: access.actor/);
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

test('bulk campaign composer exposes WhatsApp formatting, emoji insertion and a formatted preview', async () => {
  const { formatTextSelection } = await import(moduleUrl(read('evolution-manager-v2/src/pages/instance/Chat/whatsapp-formatting.ts')));
  assert.equal(formatTextSelection('Olá {{nome}} 😊', 4, 12, 'bold').next, 'Olá *{{nome}}* 😊');
  const ui = read('evolution-manager-v2/src/pages/instance/BulkMessaging/index.tsx');
  for (const format of ['bold', 'italic', 'strike', 'monospace', 'inlineCode', 'quote', 'bullet', 'numbered']) {
    assert.match(ui, new RegExp(`format: "${format}"`));
  }
  assert.match(ui, /<ChatEmojiPicker label="Inserir emoji na campanha" onSelect=\{insertMessageText\}/);
  assert.match(ui, /formatTextSelection\(message, start, end, format\)/);
  assert.match(ui, /next\.length > MAX_MESSAGE_LENGTH/);
  assert.match(ui, /<WhatsAppFormattedText text=\{mode === "groupChats" \? message : previewMessage\}/);
  const campaignRoute = read('src/api/routes/manager-saas.router.ts');
  assert.match(campaignRoute, /const personalizedMessage = recipient\.Campaign\.message\.replace\(/);
  assert.match(campaignRoute, /caption: personalizedMessage/);
  assert.match(campaignRoute, /text: personalizedMessage/);
});

test('numbered lists continue and a second Enter on an empty item returns to normal text', async () => {
  const { formatTextSelection, continueTextList } = await import(moduleUrl(read('evolution-manager-v2/src/pages/instance/Chat/whatsapp-formatting.ts')));
  const start = formatTextSelection('', 0, 0, 'numbered');
  assert.deepEqual(start, { next: '1. ', selectionStart: 3, selectionEnd: 3 });
  const first = '1. Primeiro item';
  const second = continueTextList(first, first.length, first.length);
  assert.deepEqual(second, { next: first + '\n2. ', selectionStart: first.length + 4, selectionEnd: first.length + 4 });
  const text = second.next + 'Segundo item';
  const third = continueTextList(text, text.length, text.length);
  assert.equal(third.next, text + '\n3. ');
  const exit = continueTextList(third.next, third.selectionStart, third.selectionEnd);
  assert.deepEqual(exit, { next: text + '\n', selectionStart: text.length + 1, selectionEnd: text.length + 1 });
  const prose = exit.next + 'Texto normal';
  assert.equal(continueTextList(prose, prose.length, prose.length), null);
  const empty = continueTextList('1. ', 3, 3);
  assert.deepEqual(empty, { next: '', selectionStart: 0, selectionEnd: 0 });
});

test('list continuation preserves indentation, bullet markers and sequential items, with mobile fallback', async () => {
  const { continueTextList, continueListAfterLineBreak } = await import(moduleUrl(read('evolution-manager-v2/src/pages/instance/Chat/whatsapp-formatting.ts')));
  const examples = [
    ['9. Nove', '9. Nove\n10. '],
    ['  19) Dezenove', '  19) Dezenove\n  20) '],
    ['- Texto', '- Texto\n- '],
    ['* Texto', '* Texto\n* '],
  ];
  for (const [before, after] of examples) {
    assert.equal(continueTextList(before, before.length, before.length).next, after);
    assert.equal(continueListAfterLineBreak(before + '\n', before.length + 1).next, after);
  }
  assert.equal(continueListAfterLineBreak('1. Texto\n2. \n', 13).next, '1. Texto\n');
  const inside = '1. a\n2. b\n3. c\nTexto\n8. outro';
  assert.equal(continueTextList(inside, 4, 4).next, '1. a\n2. \n3. b\n4. c\nTexto\n8. outro');
  assert.equal(continueTextList('1. texto', 1, 1), null);
  assert.equal(continueTextList('data 1. texto', 13, 13), null);
  assert.equal(continueListAfterLineBreak('Texto\n', 6), null);
});

test('formatted text editors opt into the shared list behavior, without sending on list Enter', () => {
  const root = 'evolution-manager-v2/src/';
  const textarea = read(root + 'components/ui/textarea.tsx');
  assert.match(textarea, /continueTextList\(textarea.value, textarea.selectionStart, textarea.selectionEnd\)/);
  assert.match(textarea, /event.preventDefault\(\);[\s\S]*?applyListEdit\(textarea, edit\);[\s\S]*?return;[\s\S]*?onKeyDown\?\.\(event\)/);
  assert.match(textarea, /native.inputType === "insertLineBreak"/);
  assert.match(textarea, /edit.next.length <= textarea.maxLength/);
  for (const file of ['pages/instance/Chat/messages.tsx', 'pages/instance/Chat/conversation-timeline.tsx',
    'components/chat-quick-messages.tsx', 'pages/instance/EmbedChatMessage/InputMessage/index.tsx',
    'pages/instance/BulkMessaging/index.tsx', 'pages/instance/Automation/index.tsx',
    'pages/instance/OfficeHours/index.tsx', 'pages/instance/Desk/index.tsx', 'pages/instance/Portal/index.tsx']) {
    assert.match(read(root + file), /onListEdit=/, file);
  }
});
