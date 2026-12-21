import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
const read = p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const logic=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(read('src/api/services/cloudbr-call.logic.ts'))).toString('base64'));
test('phone and LID only; no group, broadcast or injected jid',()=>{
  assert.equal(logic.isDirectCallJid('5591999999999@s.whatsapp.net'),true);
  assert.equal(logic.isDirectCallJid('123456789@lid'),true);
  for(const value of ['123@g.us','status@broadcast','123@evil.com','1234','5591999999999@s.whatsapp.net\n',null,{}])assert.equal(logic.isDirectCallJid(value),false);
});
test('experimental runtime is disabled by default and matches exact instance',()=>{
  assert.equal(logic.callsEnabled('prod',undefined),false);
  assert.equal(logic.callsEnabled('prod','production,test'),false);
  assert.equal(logic.callsEnabled('test','production, test '),true);
  assert.equal(logic.callsEnabled('anything','*'),false);
});
test('media frame byte limits and video permission',()=>{
  assert.equal(logic.validMedia('audio',1920,false),true);
  assert.equal(logic.validMedia('audio',1921,false),false);
  assert.equal(logic.validMedia('video',115200,true),true);
  assert.equal(logic.validMedia('video',115200,false),false);
  assert.equal(logic.validMedia('video',1000000,true),false);
  assert.equal(logic.validMedia('unknown',1920,true),false);
});
test('only owner or unclaimed incoming call can be accessed',()=>{
  assert.equal(logic.canAccessCall(null,'a'),true);
  assert.equal(logic.canAccessCall('a','a'),true);
  assert.equal(logic.canAccessCall('a','b'),false);
});
test('stable runtime and patched dependency stay untouched',()=>{
  const pkg=JSON.parse(read('package.json'));
  assert.equal(pkg.dependencies.baileys,'7.0.0-rc14');
  assert.match(read('Dockerfile.voip'),/baileys@7\.2\.4 baileys-voip@0\.1\.2 node-datachannel@0\.33\.7/);
  assert.match(read('src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts'),/callRuntime \? callRuntime\.baileys\.default\(socketConfig\) as WASocket : makeWASocket\(socketConfig\)/);
});
test('media ticket is single use and instance routes are authenticated and assignment checked',()=>{
  const srv=read('src/api/services/cloudbr-call.service.ts'), route=read('src/api/routes/cloudbr-call.router.ts');
  assert.match(srv,/randomBytes\(32\)/);
  assert.match(srv,/c\.token=undefined; c\.socket=socket/);
  assert.match(srv,/maxHttpBufferSize: 400_000/);
  assert.match(route,/cloudbrCallRouter\.use\('\/:instanceName',authGuard\.apikey\)/);
  assert.match(route,/ticket\.assigneeId === principal\.userId/);
  assert.match(route,/permitted\(req,remoteJid\)/);
});

test('mock provider: concurrent claim is rejected and a remote end frees the instance',async()=>{
  const {EventEmitter}=await import('node:events');
  const logicUrl='data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(read('src/api/services/cloudbr-call.logic.ts'))).toString('base64');
  const source=read('src/api/services/cloudbr-call.service.ts')
    .replace("import { Server, type Socket } from 'socket.io';","const Server = class {}; type Socket = any;")
    .replace("'./cloudbr-call.logic'",JSON.stringify(logicUrl));
  const service=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(source)).toString('base64'));
  const manager=new EventEmitter();manager.destroy=()=>{};
  const call=new EventEmitter();call.status='connecting';call.hangup=()=>{call.status='ended';call.emit('stateChange');};
  manager.place=async()=>call;
  const sock={ev:new EventEmitter()};
  const statuses={Ended:'ended',Active:'active',Ringing:'ringing',Connecting:'connecting'};
  service.attachCloudbrCalls('test',sock,{createCallManager:()=>manager,CallStatus:statuses});
  sock.ev.emit('connection.update',{connection:'open'});
  const offer={id:'remote-offer',caller:'5591999999999@s.whatsapp.net',isVideo:true,isGroup:false,accept:async()=>call,reject:async()=>{}};
  manager.emit('incoming',offer);
  const incoming=service.cloudbrCallStatus('test','u1').calls[0];
  assert.equal(incoming.video,true);
  const claimed=await service.acceptCloudbrCall('test','u1',incoming.id);
  assert.equal(claimed.token.length,64);
  await assert.rejects(service.acceptCloudbrCall('test','u2',incoming.id));
  assert.equal(service.cloudbrCallStatus('test','u2').calls.length,0);
  assert.equal(service.endCloudbrCall('other','u1',incoming.id),false);
  call.status='active';call.emit('stateChange');
  assert.equal(service.cloudbrCallStatus('test','u1').calls[0].state,'active');
  assert.equal(service.endCloudbrCall('test','u2',incoming.id),false);
  call.status='ended';call.emit('stateChange');
  assert.equal(service.cloudbrCallStatus('test','u1').calls.length,0);
  sock.ev.emit('connection.update',{connection:'close'});
});
