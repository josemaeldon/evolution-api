import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const loadTs = async path => import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read(path))).toString('base64'));
const { normalizeDeskJid, canManageTicket, canClaimTicket, chooseDeskAgent, validDeskDate, deskMetrics } = await loadTs('src/api/services/desk.logic.ts');
const { mergeDeliveryStatus, deliveryLabel } = await loadTs('evolution-manager-v2/src/pages/instance/Chat/message-status.ts');

test('accepts individual phones and LIDs; rejects groups and malicious input', () => {
  assert.equal(normalizeDeskJid('+55 (91) 99999-9999'), '5591999999999@s.whatsapp.net');
  assert.equal(normalizeDeskJid('5591999999999'), '5591999999999@s.whatsapp.net');
  assert.equal(normalizeDeskJid('123456789@lid'), '123456789@lid');
  for (const value of ['123@g.us', 'status@broadcast', 'abc', '123@evil.com', {}, null]) assert.equal(normalizeDeskJid(value), null);
});
test('claims require unassigned queue or ownership; other users cannot transfer', () => {
  const actor = {role:'user',userId:'u1'};
  assert.equal(canClaimTicket(actor,{status:'waiting',assigneeId:null}),true);
  assert.equal(canManageTicket(actor,{status:'waiting',assigneeId:null}),false);
  assert.equal(canClaimTicket(actor,{status:'active',assigneeId:'u2'}),false);
  assert.equal(canManageTicket(actor,{status:'active',assigneeId:'u1'}),true);
  assert.equal(canManageTicket({role:'admin'}, {status:'active',assigneeId:'u2'}),true);
});
test('least-loaded distribution has deterministic tie breaking', () => {
  assert.equal(chooseDeskAgent([{id:'b',load:1},{id:'c',load:0},{id:'a',load:0}]),'a');
  assert.equal(chooseDeskAgent([]),null);
});
test('schedule requires unambiguous future date', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  assert.equal(validDeskDate('2026-12-21T09:30:00-03:00', now).toISOString(),'2026-12-21T12:30:00.000Z');
  for (const date of ['2026-12-21T12:30:00','2026-12-21T11:00:00Z','bad','2028-01-01T00:00:00Z']) assert.equal(validDeskDate(date,now),null);
});
test('metrics omit unanswered and unresolved conversations', () => {
  const openedAt = new Date(0);
  assert.deepEqual(deskMetrics([{openedAt,firstResponseAt:new Date(12000),closedAt:new Date(40000)},{openedAt,firstResponseAt:null,closedAt:null}]),{firstResponseSeconds:12,resolutionSeconds:40});
  assert.deepEqual(deskMetrics([]),{firstResponseSeconds:null,resolutionSeconds:null});
});
test('out-of-order delivery acknowledgements do not downgrade read status', () => {
  assert.equal(mergeDeliveryStatus('READ','SERVER_ACK'),'READ');
  assert.equal(mergeDeliveryStatus('PENDING','ERROR'),'ERROR');
  assert.equal(mergeDeliveryStatus('DELIVERY_ACK','ERROR'),'DELIVERY_ACK');
  assert.equal(mergeDeliveryStatus('ERROR','SERVER_ACK'),'SERVER_ACK');
  assert.equal(mergeDeliveryStatus('EDITED','READ'),'EDITED');
  assert.equal(deliveryLabel('READ'),'Lida');
});
test('both PostgreSQL providers have matching desk tables and migration', () => {
  const a = read('prisma/postgresql-migrations/20261221000000_service_desk/migration.sql');
  assert.equal(a,read('prisma/psql_bouncer-migrations/20261221000000_service_desk/migration.sql'));
  for (const provider of ['postgresql','psql_bouncer']) {
    const schema=read('prisma/'+provider+'-schema.prisma');
    for (const table of ['DeskTicket','DeskDepartment','DeskTask','DeskAgent','DeskMessageMark','DeskEvent']) {
      assert.ok(schema.includes('model '+table+' {'));
      assert.ok(a.includes('CREATE TABLE "'+table+'"'));
    }
  }
  assert.match(a,/UNIQUE \("instanceId", "remoteJid"\)/);
});
test('assignment and send claims are atomic and uncertain sends do not requeue', () => {
  const router=read('src/api/routes/desk.router.ts');
  const worker=read('src/api/services/desk.service.ts');
  assert.match(router,/version: ticket.version[\s\S]{0,120}version: \{ increment: 1 \}/);
  assert.match(router,/tx.deskEvent.create/);
  assert.match(worker,/id: job.id, status: 'pending'[\s\S]{0,80}status: 'sending'/);
  assert.match(worker,/status: 'review'/);
  assert.doesNotMatch(worker,/status: 'sending'.*status: 'pending'/);
});
test('desk routes mount after session authentication, and message sends enforce assignment', () => {
  const routes=read('src/api/routes/manager-saas.router.ts');
  assert.ok(routes.indexOf("router.use(async (req, res, next)") < routes.indexOf("router.use('/instance/:instanceId/desk'"));
  assert.match(read('src/api/routes/sendMessage.router.ts'), /'sendText'\), \.\.\.guards, enforceDeskAssignment/);
  assert.match(read('src/api/routes/desk.router.ts'),/companyId: actor.companyId/);
});

test('holiday periods use the instance timezone and inclusive calendar dates', async () => {
  const { validOfficeExceptions, isOfficeException } = await loadTs('src/utils/officeExceptions.ts');
  const config = [{from:'2026-12-21',to:'2026-12-25',label:'Férias'}];
  assert.ok(validOfficeExceptions(config));
  assert.equal(isOfficeException(config,'America/Belem',new Date('2026-12-21T02:59:59Z')),false);
  assert.equal(isOfficeException(config,'America/Belem',new Date('2026-12-21T03:00:00Z')),true);
  assert.equal(isOfficeException(config,'America/Belem',new Date('2026-12-26T03:00:00Z')),false);
  assert.equal(validOfficeExceptions([{from:'2026-02-30',to:'2026-03-01',label:''}]),false);
});
test('campaign worker reserves the interval and does not retry uncertain sends', () => {
  const r = read('src/api/routes/manager-saas.router.ts');
  assert.match(r,/nextSendAt: scheduled/);
  assert.match(r,/Recipients: \{ none: \{ status: 'sending' \} \}/);
  assert.match(r,/status: 'review', error: 'Envio interrompido/);
  assert.match(r,/retry-failed/);
});
test('automation revisions and safe import are persisted and scoped', () => {
  const r = read('src/api/routes/automation.router.ts');
  assert.match(r,/validate-definition/);
  assert.match(r,/tx.automationRevision.create/);
  assert.match(r,/Instance: \{ name: req.params.instanceName \}/);
  const u = read('evolution-manager-v2/src/pages/instance/Automation/index.tsx');
  assert.match(u,/Simulação local, sem envio/);
});

const { parseAutomationDefinition, nextAutomationNode, automationVariables, automationDecision, renderAutomationText } =
  await loadTs('src/api/services/automation.definition.ts');
const stage = (id, kind, buttons = [], extra = {}) => ({ id, kind, title: id, body: 'Mensagem', x: 0, y: 0,
  buttons: buttons.map(id => ({id,label:id})), ...extra });
const advancedFlow = () => ({
  startNodeId:'input',
  nodes:[stage('input','input',['next'],{variable:'resposta'}),
    stage('decide','condition',['yes','no'],{variable:'resposta',operator:'equals',value:'sim'}),
    stage('set','set',['next'],{variable:'saudacao',value:'Olá {{resposta}}'}),
    stage('human','handoff',[],{departmentId:'dept1'}),
    stage('end','text',[],{body:'{{saudacao}}'})],
  edges:[{source:'input',buttonId:'next',target:'decide'},
    {source:'decide',buttonId:'yes',target:'set'}, {source:'decide',buttonId:'no',target:'human'},
    {source:'set',buttonId:'next',target:'end'}],
});
test('advanced flow validates captured inputs, fixed branch ports, variables and human transfer', () => {
  const parsed = parseAutomationDefinition(advancedFlow());
  assert.ok(parsed);
  const decide = nextAutomationNode(parsed, 'input', 'next');
  assert.equal(automationDecision(decide, {resposta:'sim'}), 'yes');
  assert.equal(automationDecision(decide, {resposta:'não'}), 'no');
  assert.equal(nextAutomationNode(parsed,'decide','no').departmentId,'dept1');
  const set = nextAutomationNode(parsed,'decide','yes');
  assert.equal(renderAutomationText(set.value,{resposta:'sim'}),'Olá sim');
});
test('rejects malformed ports, missing connections and prototype variables', () => {
  for (const mutate of [
    f=>f.nodes[0].variable='constructor', f=>f.nodes[1].operator='regex',
    f=>f.nodes[1].buttons[0].id='maybe', f=>f.edges.pop(), f=>f.nodes[3].departmentId='other/root',
  ]) { const f=advancedFlow();mutate(f);assert.equal(parseAutomationDefinition(f),null); }
  const vars=automationVariables(JSON.parse('{"constructor":"bad","normal":"valid","nested":{}}'));
  assert.deepEqual(vars,{normal:'valid'});
  assert.equal(renderAutomationText('{{constructor}} {{toString}} {{normal}}',vars),'  valid');
});
test('legacy button-to-text flow remains valid', () => {
  const f={startNodeId:'a',nodes:[stage('a','buttons',['ok']),stage('b','text')],edges:[{source:'a',buttonId:'ok',target:'b'}]};
  assert.equal(nextAutomationNode(parseAutomationDefinition(f),'a','ok').kind,'text');
});

test('conversation status uses existing queue lifecycle, releases assignment and reopens without stale metrics', async () => {
  const { isConversationStatus, planConversationStatus, canSetConversationStatus } = await loadTs('src/api/services/desk.logic.ts');
  const now = new Date('2026-12-21T19:00:00Z');
  assert.equal(isConversationStatus('waiting'), true);
  assert.equal(isConversationStatus('active'), true);
  assert.equal(isConversationStatus('closed'), true);
  for (const value of ['open', 'done', 1, {}, null]) assert.equal(isConversationStatus(value), false);
  const user = { role: 'user', userId: 'u1' };
  assert.equal(canSetConversationStatus(user, null), true);
  assert.equal(canSetConversationStatus(user, {status:'waiting',assigneeId:null}), true);
  assert.equal(canSetConversationStatus(user, {status:'active',assigneeId:'u2'}), false);
  assert.equal(canSetConversationStatus({role:'admin',userId:'u3'}, {status:'active',assigneeId:'u2'}), true);
  assert.equal(canSetConversationStatus({role:'user'}, null), false);
  assert.deepEqual(planConversationStatus(null, 'waiting', 'u1', now), {status:'waiting',assigneeId:null,assignedAt:null,closedAt:null});
  assert.deepEqual(planConversationStatus(null, 'active', 'u1', now), {status:'active',assigneeId:'u1',assignedAt:now,closedAt:null});
  assert.deepEqual(planConversationStatus({status:'active',assigneeId:'u1'}, 'waiting', 'u1', now), {status:'waiting',assigneeId:null,assignedAt:null,closedAt:null});
  assert.deepEqual(planConversationStatus({status:'active',assigneeId:'u1'}, 'closed', 'u1', now), {status:'closed',closedAt:now});
  const reopened = planConversationStatus({status:'closed',assigneeId:'u1'}, 'active', 'u2', now);
  assert.equal(reopened.assigneeId,'u2');
  assert.equal(reopened.closedAt,null);
  assert.equal(reopened.openedAt,now);
  assert.equal(reopened.firstResponseAt,null);
  assert.equal(reopened.satisfaction,null);
  assert.equal(reopened.stage,'new');
  assert.equal(planConversationStatus(null,'active',undefined,now).assigneeId,null);
  assert.equal(canClaimTicket(user,{status:'active',assigneeId:null}),true);
});

test('conversation status routes are tenant scoped, versioned and batched, with no WhatsApp sends', () => {
  const route = read('src/api/routes/desk.router.ts');
  const start = route.indexOf("deskRouter.post('/conversation-statuses'");
  const end = route.indexOf("deskRouter.post('/departments'",start);
  const block = route.slice(start,end);
  assert.match(block,/raw.length > 500/);
  assert.match(block,/instanceId: s.instance.id, remoteJid: \{ in: jids \}/);
  assert.match(block,/canSetConversationStatus\(s.actor, ticket\)/);
  assert.match(block,/ticket\?\.version \?\? null/);
  assert.match(block,/where: \{ id: ticket.id, instanceId: s.instance.id, version: ticket.version \}/);
  assert.match(block,/kind: 'conversation_status'/);
  assert.match(block,/department.members.includes\(actorId\)/);
  assert.match(block,/P2002/);
  assert.doesNotMatch(block,/sendMessage|sendPresence|webhook/);
  const ui = read('evolution-manager-v2/src/pages/instance/Chat/index.tsx');
  assert.match(ui,/ContactConversationMenu/);
  assert.match(ui,/headerStatus=/);
  assert.match(ui,/justify-between gap-2[\s\S]{0,200}ConversationStatusBadge/);
  assert.match(ui,/statusByJid.get\(jid\)\?\.version \?\? null/);
  const submenu = read('evolution-manager-v2/src/pages/instance/Chat/conversation-status.tsx');
  assert.match(submenu,/Status da Conversa/);
  assert.match(submenu,/Menu.SubContent/);
  for (const label of ['Disponível','Em atendimento','Encerrada']) assert.ok(submenu.includes(label));
});

test('explicit opening is required even for assigned agents and administrators', async () => {
  const { canOpenChat, hasOpenedChat } = await loadTs('src/api/services/desk.logic.ts');
  const a = { role: 'user', userId: 'a' }, b = { role: 'user', userId: 'b' };
  const admin = { role: 'admin', userId: 'admin' }, global = { role: 'superadmin' };
  const assigned = { status: 'active', assigneeId: 'a', chatOpenedBy: null, chatOpenedAt: null };
  assert.equal(hasOpenedChat(a, assigned), false);
  assert.equal(canOpenChat(a, assigned), true);
  assert.equal(canOpenChat(b, assigned), false);
  const opened = { ...assigned, chatOpenedBy: 'a', chatOpenedAt: new Date() };
  assert.equal(hasOpenedChat(a, opened), true);
  assert.equal(hasOpenedChat(b, opened), false);
  assert.equal(canOpenChat(b, opened), false);
  assert.equal(canOpenChat(admin, opened), true);
  assert.equal(hasOpenedChat(admin, opened), false);
  assert.equal(canOpenChat(global, opened), true);
  assert.equal(hasOpenedChat(global, { ...opened, assigneeId: null, chatOpenedBy: 'global' }), true);
  assert.equal(hasOpenedChat(a, { ...opened, status: 'closed' }), false);
  assert.equal(canOpenChat(b, { ...opened, status: 'closed' }), true);
  assert.equal(hasOpenedChat(b, { ...opened, assigneeId: 'b', chatOpenedBy: null }), false);
  assert.equal(hasOpenedChat(a, null), false);
});
test('transfer requests use private records and atomic version checks; administrator can assign any active company agent', () => {
  const route = read('src/api/routes/desk.router.ts');
  assert.match(route,/chatActorId\(s.actor\) !== detail.ownerId/);
  assert.match(route,/id !== d.ownerId && id !== d.requesterId/);
  assert.match(route,/ticket.chatOpenedAt\?\.toISOString\(\) !== detail.openedAt/);
  assert.match(route,/decision === 'accepted'\s*\?\s*\{\s*assigneeId: detail.requesterId,\s*assignedAt: new Date\(\),\s*chatOpenedBy: null,\s*chatOpenedAt: null/);
  assert.match(route,/id: targetId, companyId: s.instance.companyId, active: true/);
  assert.match(route,/assigning &&\s*\(!isAdmin\(s.actor\)/);
  assert.match(route,/kind: 'transfer_request'/);
  assert.match(route,/kind: 'transfer_decision'/);
  assert.match(route,/assigneeName/);
  const ui = read('evolution-manager-v2/src/pages/instance/Chat/index.tsx');
  for (const label of ['Abrir conversa', 'Pedir permissão para assumir', 'Atribuir a um atendente', 'Anotação privada', 'Aceitar', 'Recusar']) assert.ok(ui.includes(label));
  assert.match(ui,/transferRequests.data/);
  assert.match(read('evolution-manager-v2/src/pages/instance/Chat/messages.tsx'),/!attendanceReady \? attendancePrompt/);
});
test('private transfer requests and open/reopen activity follow the conversation timeline', () => {
  const chat = read('src/api/routes/chat.router.ts');
  const messages = read('evolution-manager-v2/src/pages/instance/Chat/messages.tsx');
  const timeline = read('evolution-manager-v2/src/pages/instance/Chat/conversation-timeline.tsx');
  assert.match(chat, /kind: \{ in: \['chat_opened', 'incoming_reopened', 'transfer_decision'\] \}/);
  assert.match(chat, /access\.actor !== `user:\$\{String\(detail\.requesterId/);
  assert.match(chat, /Conversa reaberta após uma nova mensagem do contato/);
  assert.match(messages, /for \(const note of transferNotes \|\| \[\]\) items\.push/);
  assert.match(messages, /item\.transferNote \?/);
  assert.match(timeline, /entry\.kind === "attendance"/);
});
test('attendance gate is enforced for human sends, reactions, form invites and bank charges; both providers migrate', () => {
  const worker = read('src/api/services/desk.service.ts');
  const forms = read('src/api/routes/chat-form.router.ts');
  assert.match(worker,/jids\.some\(\(jid: string\) => !hasOpenedChat\(principal, tickets\.find/);
  assert.match(worker,/if \(!principal\) return next\(\)/);
  assert.match(read('src/api/routes/sendMessage.router.ts'),/'sendReaction'\), \.\.\.guards, enforceDeskAssignment/);
  assert.match(read('src/api/routes/pix.router.ts'),/'\/create-sicoob\/:instanceName',\s+auth,\s+enforceDeskAssignment/);
  assert.match(forms,/invite', authGuard.apikey, enforceDeskAssignment/);
  assert.match(forms,/schedules', authGuard\.apikey, async/);
  assert.doesNotMatch(forms,/schedules', authGuard\.apikey, enforceDeskAssignment/);
  const a = read('prisma/postgresql-migrations/20261221050000_chat_open_gate/migration.sql');
  assert.equal(a,read('prisma/psql_bouncer-migrations/20261221050000_chat_open_gate/migration.sql'));
  for (const provider of ['postgresql','psql_bouncer']) assert.match(read('prisma/'+provider+'-schema.prisma'),/chatOpenedBy String\?[^\n]*\n  chatOpenedAt DateTime\?/);
});

test('reopening label survives release and transfer without unlocking unconfirmed attendance', async () => {
  const { hasConversationOpenedBefore, hasOpenedChat } = await loadTs('src/api/services/desk.logic.ts');
  const fresh = { status: 'waiting', assigneeId: null, chatOpenedAt: null, firstResponseAt: null, events: [] };
  assert.equal(hasConversationOpenedBefore(null), false);
  assert.equal(hasConversationOpenedBefore(fresh), false);
  assert.equal(hasConversationOpenedBefore({ ...fresh, status: 'active', assigneeId: 'a' }), false);
  assert.equal(hasConversationOpenedBefore({ ...fresh, status: 'active', chatOpenedAt: new Date() }), true);
  const released = { ...fresh, events: [{ id: 'past-opening' }] };
  assert.equal(hasConversationOpenedBefore(released), true);
  assert.equal(hasOpenedChat({ role: 'user', userId: 'a' }, released), false);
  assert.equal(hasConversationOpenedBefore({ ...fresh, firstResponseAt: new Date() }), true);
  assert.equal(hasConversationOpenedBefore({ ...fresh, status: 'closed' }), true);
  const router = read('src/api/routes/desk.router.ts');
  assert.match(router,/openingEventKinds = \['chat_opened', 'incoming_reopened'\]/);
  assert.match(router,/kind: \{ in: openingEventKinds \} \}, take: 1/);
  assert.match(router,/hasOpenedBefore: hasConversationOpenedBefore/);
  assert.match(router,/records.map\(\(r\) => \(\{\s*\.\.\.conversationStatusView\(r\)/);
  const ui = read('evolution-manager-v2/src/pages/instance/Chat/index.tsx');
  assert.match(ui,/isReopening \? "Reabrir conversa" : "Abrir conversa"/);
  assert.match(ui,/ownedByAnother \? isAdministrator \? "Assumir conversa"/);
});

test('only direct incoming content can release a closed conversation, with provider timestamp safeguards', async () => {
  const { inboundDeskTarget } = await loadTs('src/api/services/desk.logic.ts');
  const now = Date.parse('2026-12-21T22:00:00.123Z');
  const input = { remoteJid:'5591999999999@s.whatsapp.net', remoteJidAlt:'123456789@lid', fromMe:false,
    id:'example-message', messageType:'conversation', timestamp:Math.floor(now / 1000) };
  const target = inboundDeskTarget(input, now);
  assert.deepEqual(target.jids, [input.remoteJid, input.remoteJidAlt]);
  assert.equal(target.closedBefore.getTime(), now);
  assert.equal(inboundDeskTarget({ ...input, timestamp:Math.floor(now / 1000) - 10 }, now).closedBefore.getTime(), Math.floor(now / 1000) * 1000 - 9001);
  for (const patch of [{fromMe:true},{fromMe:undefined},{remoteJid:'status@broadcast'},{remoteJid:'123@g.us'},
    {messageType:'reactionMessage'},{messageType:'protocolMessage'},{messageType:'system'},{id:''},{timestamp:undefined},{timestamp:now+300000}])
    assert.equal(inboundDeskTarget({...input,...patch}, now), null);
  assert.ok(inboundDeskTarget({...input,messageType:'statusMentionMessage'},now));
  assert.ok(inboundDeskTarget({...input,messageType:'audioMessage'},now));
});
test('incoming reopening is atomic, preserves the department and waits for explicit attendance instead of automatic assignment', () => {
  const service = read('src/api/services/desk.service.ts');
  assert.match(service,/status: 'closed', closedAt: \{ lte: target.closedBefore \}/);
  assert.match(service,/status: 'waiting',\s*stage: 'new',\s*awaitingReopen: true,\s*assigneeId: null/);
  assert.match(service,/chatOpenedBy: null,\s*chatOpenedAt: null,\s*firstResponseAt: null,\s*closedAt: null/);
  assert.match(service,/version: ticket.version, status: 'closed'/);
  assert.match(service,/kind: 'incoming_reopened'/);
  assert.match(service,/if \(alreadyStored\) return/);
  assert.match(service,/if \(seen\) return/);
  assert.match(service,/ticket.awaitingReopen/);
  assert.match(service,/departmentId: department.id,\s*awaitingReopen: false/);
  const router = read('src/api/routes/desk.router.ts');
  assert.match(router,/assigning \? targetId : actorId \|\| null,\s*assignedAt: now,\s*awaitingReopen: false/);
  for (const path of ['whatsapp/whatsapp.baileys.service.ts','meta/whatsapp.business.service.ts','evolution/evolution.channel.service.ts']) {
    assert.match(read('src/api/integrations/channel/'+path),/await reopenDeskOnInbound\(this.instanceId/);
  }
  assert.match(read('src/api/routes/cloudbr-call.router.ts'),/awaitingReopen: false/);
  const sql = read('prisma/postgresql-migrations/20261221060000_inbound_conversation_reopen/migration.sql');
  assert.equal(sql,read('prisma/psql_bouncer-migrations/20261221060000_inbound_conversation_reopen/migration.sql'));
  for (const provider of ['postgresql','psql_bouncer']) assert.match(read('prisma/'+provider+'-schema.prisma'),/awaitingReopen Boolean @default\(false\)/);
});
