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
  assert.match(read('src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts'),/callRuntime \? \(callRuntime\.baileys\.default\(socketConfig\) as WASocket\) : makeWASocket\(socketConfig\)/);
});
test('media ticket is single use and instance routes are authenticated and assignment checked',()=>{
  const srv=read('src/api/services/cloudbr-call.service.ts'), route=read('src/api/routes/cloudbr-call.router.ts');
  assert.match(srv,/randomBytes\(32\)/);
  assert.match(srv,/c\.token = undefined;\s*c\.socket = socket/);
  assert.match(srv,/maxHttpBufferSize: 400_000/);
  assert.match(route,/cloudbrCallRouter\.use\('\/:instanceName',\s*authGuard\.apikey\)/);
  assert.match(route,/ticket\.assigneeId === principal\.userId/);
  assert.match(route,/permitted\(req,\s*remoteJid\)/);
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
  const offer={id:'remote-offer',callerPn:'invalid',caller:'5591999999999:23@s.whatsapp.net',from:'123456789:1@lid',isVideo:true,isGroup:false,accept:async()=>call,reject:async()=>{}};
  manager.emit('incoming',offer);
  const incoming=service.cloudbrCallStatus('test','u1').calls[0];
  assert.equal(incoming.video,true);
  assert.equal(incoming.instanceName,"test");
  assert.equal(incoming.jid,"5591999999999@s.whatsapp.net");
  assert.deepEqual(service.cloudbrCallJids("test",incoming.id),["5591999999999@s.whatsapp.net","123456789@lid"]);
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

test('incoming phone aliases and device JIDs normalize without accepting group calls',()=>{
  assert.deepEqual(logic.incomingCallJids({callerPn:'5591999999999',caller:'123456789:4@hosted.lid'}),['5591999999999@s.whatsapp.net','123456789@lid']);
  assert.deepEqual(logic.incomingCallJids({caller:'123456789@g.us',from:'123456789@broadcast'}),[]);
  assert.deepEqual(logic.incomingCallJids({callerPn:'5591999999999',isGroup:true}),[]);
});
test('global call panel is mounted above all authenticated Manager pages and uses the call instance',()=>{
  const base='evolution-manager-v2/src/';
  const panel=read(base+'pages/instance/Chat/calls.tsx');
  assert.match(read(base+'routes/index.tsx'),/element: <CloudbrCallBoundary \/>, children:/);
  assert.doesNotMatch(read(base+'pages/instance/Chat/index.tsx'),/calling\.panel/);
  assert.match(panel,/createPortal\(panel,document\.body\)/);
  assert.match(panel,/zIndex:2147483647/);
  assert.match(panel,/apiGlobal\.get\("\/cloudbr-calls"\)/);
  assert.match(panel,/routeFor\(old\.instanceName\)/);
  assert.match(panel,/refetchIntervalInBackground:true/);
  const route=read('src/api/routes/cloudbr-call.router.ts');
  assert.match(route,/principal \? \{ companyId: principal\.companyId \}/);
  assert.match(route,/assigneeId: operatorId \|\| null/);
  assert.match(route,/hasOpenedChat\(principal, ticket\)/);
  assert.match(route,/version: ticket.version/);
  assert.match(route,/members: \{ has: operatorId \}/);
});
test('metadata gate coalesces, serializes and pauses queued lookups on 429',async()=>{
  const source=read('src/api/services/group-metadata-gate.ts');
  const {GroupMetadataGate,isGroupRateLimit}=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(source)).toString('base64'));
  assert.equal(isGroupRateLimit({data:429,output:{statusCode:500}}),true);
  assert.equal(isGroupRateLimit(new Error('rate-overlimit')),true);
  assert.equal(isGroupRateLimit(new Error('not found')),false);
  let now=1000, calls=0, warnings=[];
  const gate=new GroupMetadataGate(1000,()=>now,async ms=>{now+=ms;});
  const request=(id,fail=false)=>gate.request(id,async()=>{calls++; if(fail)throw {data:429};return id;},ms=>warnings.push(ms),()=>{});
  const first=request('a');
  assert.equal(first,request('a'));
  assert.equal(await first,'a');
  assert.equal(await request('a'),'a');
  assert.equal(calls,1);
  const failed=request('b',true), queued=request('c');
  assert.equal(await failed,null);
  assert.equal(await queued,null);
  assert.equal(await request('d'),null);
  assert.equal(calls,2);
  assert.deepEqual(warnings,[60000]);
  assert.equal(gate.cached('a'),'a');
  now+=60000;
  assert.equal(await request('d',true),null);
  assert.deepEqual(warnings,[60000,120000]);
  now+=120000;
  assert.equal(await request('e'),'e');
  assert.equal(calls,4);
});

test('direct call signaling accepts short LIDs and rejects offline and group offers',()=>{
  const offer={tag:'call',attrs:{from:'1234:2@lid'},content:[{tag:'offer',attrs:{'call-id':'raw-1','call-creator':'1234@lid'},content:[{tag:'video',attrs:{}}]}]};
  const signal=logic.rawCallSignal(offer);
  assert.equal(signal.kind,'offer');
  assert.equal(signal.offer.isVideo,true);
  assert.deepEqual(logic.incomingCallJids(signal.offer),['1234@lid']);
  assert.equal(logic.rawCallSignal({...offer,attrs:{...offer.attrs,offline:'1'}}),null);
  assert.equal(logic.rawCallSignal({...offer,attrs:{from:'1234@g.us'}}),null);
  assert.equal(logic.rawCallSignal({...offer,content:[{...offer.content[0],attrs:{...offer.content[0].attrs,'group-jid':'1234@g.us'}}]}),null);
  assert.equal(logic.rawCallSignal({...offer,content:[{tag:'terminate',attrs:{'call-id':'raw-1'}}]}).kind,'end');
});

test('raw WhatsApp signal is visible immediately, reconciles with actual ringing offer, and accepts only once',async()=>{
  const {EventEmitter}=await import('node:events');
  const logicUrl='data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(read('src/api/services/cloudbr-call.logic.ts'))).toString('base64');
  const source=read('src/api/services/cloudbr-call.service.ts')
    .replace("import { Server, type Socket } from 'socket.io';","const Server = class {}; type Socket = any;")
    .replace("'./cloudbr-call.logic'",JSON.stringify(logicUrl));
  const service=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(source)).toString('base64'));
  const manager=new EventEmitter();manager.ringing=new Map();manager.destroy=()=>{};
  const sock={ev:new EventEmitter(),ws:new EventEmitter()};
  const call=new EventEmitter();call.status='connecting';let hangups=0;call.hangup=()=>{hangups++;};
  let accepts=0;const diagnostics=[];
  service.attachCloudbrCalls('raw-test',sock,{createCallManager:()=>manager,CallStatus:{Connecting:'connecting',Ended:'ended'}},msg=>diagnostics.push(msg));
  sock.ev.emit('connection.update',{connection:'open'});
  const packet={tag:'call',attrs:{from:'1234:1@lid'},content:[{tag:'offer',attrs:{'call-id':'r1','call-creator':'1234@lid'}}]};
  sock.ws.emit('CB:call',packet);
  const first=service.cloudbrCallStatus('raw-test','a').calls[0];
  assert.equal(first.state,'incoming');
  assert.equal(first.answerable,false);
  await assert.rejects(service.acceptCloudbrCall('raw-test','a',first.id));
  // A lost/delayed incoming event is recoverable from the provider's public ringing map.
  manager.ringing.set('r1',{id:'r1',caller:'1234@lid',callerPn:'5591999999999@s.whatsapp.net',isVideo:false,accept:async()=>{accepts++;manager.ringing.delete('r1');return call;},reject:async()=>{}});
  const upgraded=service.cloudbrCallStatus('raw-test','a').calls[0];
  assert.equal(upgraded.id,first.id);
  assert.equal(upgraded.answerable,true);
  assert.equal(upgraded.jid,'5591999999999@s.whatsapp.net');
  sock.ws.emit('CB:call',packet);
  assert.equal(service.cloudbrCallStatus('raw-test','a').calls.length,1);
  await service.acceptCloudbrCall('raw-test','a',first.id);
  await assert.rejects(service.acceptCloudbrCall('raw-test','b',first.id));
  assert.equal(accepts,1);
  assert.equal(service.cloudbrCallStatus('raw-test','b').calls.length,0);
  assert.ok(diagnostics.includes('incoming signal: waiting for VoIP offer'));
  assert.ok(diagnostics.includes('incoming ready: VoIP offer reconciled'));
  assert.equal(service.endCloudbrCall('raw-test','a',first.id),true);
  // The HTTP fallback after a socket ends the call must not produce 409 or another hangup.
  assert.equal(service.endCloudbrCall('raw-test','a',first.id),true);
  assert.equal(hangups,1);
  assert.deepEqual(service.cloudbrCallJids('raw-test',first.id),[]);
  assert.ok(service.cloudbrCallJids('raw-test',first.id,true).length);
  assert.equal(service.endCloudbrCall('raw-test','b',first.id),false);
  assert.equal(service.endCloudbrCall('another-instance','a',first.id),false);
  assert.match(read('src/api/routes/cloudbr-call.router.ts'),/cloudbrCallJids\(req.params.instanceName,\s*req.params.id,\s*true\)/);
  // Late replay cannot resurrect an ended call.
  sock.ws.emit('CB:call',packet);
  assert.equal(service.cloudbrCallStatus('raw-test','a').calls.length,0);
  sock.ev.emit('connection.update',{connection:'close'});
});
test('native Baileys event fallback does not depend on the raw websocket listener',async()=>{
  const {EventEmitter}=await import('node:events');
  const logicUrl='data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(read('src/api/services/cloudbr-call.logic.ts'))).toString('base64');
  const source=read('src/api/services/cloudbr-call.service.ts').replace("import { Server, type Socket } from 'socket.io';","const Server = class {}; type Socket = any;").replace("'./cloudbr-call.logic'",JSON.stringify(logicUrl));
  const service=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(source)).toString('base64'));
  const manager=new EventEmitter();manager.ringing=new Map();manager.destroy=()=>{};
  const sock={ev:new EventEmitter()};
  service.attachCloudbrCalls('event-test',sock,{createCallManager:()=>manager});
  sock.ev.emit('connection.update',{connection:'open'});
  sock.ev.emit('call',[{id:'evt',status:'offer',from:'1234:1@lid',isVideo:true}]);
  assert.equal(service.cloudbrCallStatus('event-test','a').calls[0].video,true);
  sock.ev.emit('call',[{id:'evt',status:'terminate'}]);
  assert.equal(service.cloudbrCallStatus('event-test','a').calls.length,0);
  sock.ev.emit('connection.update',{connection:'close'});
});
