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
  assert.match(router,/version: ticket.version.*version: \{ increment: 1 \}/);
  assert.match(router,/tx.deskEvent.create/);
  assert.match(worker,/id: job.id, status: 'pending'.*status: 'sending'/);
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
