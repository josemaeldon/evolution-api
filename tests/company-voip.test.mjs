import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { EventEmitter } from 'node:events';
import test from 'node:test';
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const url = source => 'data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(source)).toString('base64');
const logicUrl = url(read('src/api/services/cloudbr-call.logic.ts'));
const { resolveVoipPolicy, permitsVoip, validVoipSettings, disabledVoip, unrestrictedVoip } = await import(logicUrl);
const service = await import(url(read('src/api/services/cloudbr-call.service.ts')
  .replace("import { Server, type Socket } from 'socket.io';", "const Server = class {}; type Socket = any;")
  .replace("'./cloudbr-call.logic'", JSON.stringify(logicUrl))));
const company = { active: true, voipEnabled: true, voipVoice: true, voipVideo: false, voipIncoming: true, voipOutgoing: false };
const instance = { name: 'test', integration: 'WHATSAPP-BAILEYS', voipEnabled: true, Company: company };
test('managed company works without environment variable; explicit disable overrides legacy', () => {
  const policy = resolveVoipPolicy(instance);
  assert.equal(policy.enabled, true);
  assert.equal(permitsVoip(policy, 'incoming', false), true);
  assert.equal(permitsVoip(policy, 'incoming', true), false);
  assert.equal(permitsVoip(policy, 'outgoing', false), false);
  assert.equal(resolveVoipPolicy({...instance, Company:{...company, voipEnabled:false}}, 'test').enabled,false);
  assert.equal(resolveVoipPolicy({...instance, Company:{...company, active:false}}, 'test').enabled,false);
  assert.equal(resolveVoipPolicy({...instance, voipEnabled:null}, 'test').enabled,false);
  assert.equal(resolveVoipPolicy({...instance, integration:'WHATSAPP-BUSINESS'}, 'test').enabled,false);
});
test('old unconfigured companies and instances retain exact environment behavior', () => {
  const old = {...instance, voipEnabled:null, Company:{...company, voipEnabled:null}};
  assert.deepEqual(resolveVoipPolicy(old,'other, test '),unrestrictedVoip);
  assert.deepEqual(resolveVoipPolicy(old,'testing'),disabledVoip);
  assert.deepEqual(resolveVoipPolicy({...old, voipEnabled:false},'test'),disabledVoip);
  assert.deepEqual(resolveVoipPolicy({...old, Company:null},'test'),unrestrictedVoip);
});
test('strict settings validation: bools and integer bounded quota only', () => {
  const {active,...settings} = company;
  assert.equal(validVoipSettings({...settings,maxVoipInstances:0}),true);
  assert.equal(validVoipSettings({...settings,maxVoipInstances:4}),true);
  for (const v of [-1,0.5,'1',Infinity,100001]) assert.equal(validVoipSettings({...settings,maxVoipInstances:v}),false);
  assert.equal(validVoipSettings({...settings,voipVoice:'false',maxVoipInstances:0}),false);
});
test('engine enforces media type and direction even without allowlist; revocation ends owned call', async () => {
  const manager=new EventEmitter();manager.destroy=()=>{};
  const call=new EventEmitter();call.status='active';let hangups=0;call.hangup=()=>{hangups++;};manager.place=async()=>call;
  const sock={ev:new EventEmitter()};
  const policy=resolveVoipPolicy(instance);
  service.attachCloudbrCalls('dynamic-voip',sock,{createCallManager:()=>manager,CallStatus:{Active:'active',Ended:'ended'}},undefined,undefined,policy);
  sock.ev.emit('connection.update',{connection:'open'});
  assert.equal(service.cloudbrCallStatus('dynamic-voip','user').enabled,true);
  await assert.rejects(service.placeCloudbrCall('dynamic-voip','user','5591999999999@s.whatsapp.net',false),/não permitida/);
  manager.emit('incoming',{id:'video',caller:'5591999999999@s.whatsapp.net',isVideo:true});
  assert.equal(service.cloudbrCallStatus('dynamic-voip','user').calls.length,0);
  service.updateCloudbrCallPolicy('dynamic-voip',unrestrictedVoip);
  const placed=await service.placeCloudbrCall('dynamic-voip','user','5591999999999@s.whatsapp.net',false);
  assert.ok(placed.id);
  service.revokeCloudbrActor('user',['other']);
  assert.equal(hangups,0);
  service.revokeCloudbrActor('user',['dynamic-voip']);
  assert.equal(hangups,1);
  service.updateCloudbrCallPolicy('dynamic-voip',disabledVoip);
  assert.equal(service.cloudbrCallStatus('dynamic-voip','user').enabled,false);
  sock.ev.emit('connection.update',{connection:'close'});
});
test('manager authorization, transaction quota, audit and media endpoint without legacy env', () => {
  const route=read('src/api/routes/manager-saas.router.ts');
  const callRoute=read('src/api/routes/cloudbr-call.router.ts');
  assert.match(route,/router.patch\('\/companies\/:companyId\/voip'[\s\S]*?principal.role !== 'superadmin'/);
  assert.match(route,/FOR UPDATE/);
  assert.match(route,/count >= company.maxVoipInstances/);
  assert.match(route,/managerVoipAudit.create/);
  assert.match(callRoute,/voipAllowed: true/);
  assert.match(callRoute,/permitsVoip\(policy, 'outgoing', video\)/);
  assert.match(callRoute,/permitsVoip\(policy, 'incoming', call.video\)/);
  assert.doesNotMatch(read('src/api/services/cloudbr-call.service.ts').split('export function initCloudbrCallMedia')[1],/CLOUDBR_VOIP_INSTANCES/);
  const name='20261221030000_company_voip/migration.sql';
  assert.equal(read('prisma/postgresql-migrations/'+name),read('prisma/psql_bouncer-migrations/'+name));
});
