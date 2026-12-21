// Runs inside the complete image, with both real versions of the installed
// Baileys module. This is an offline protobuf/serialization smoke test, not
// proof of delivery on a real WhatsApp client.
import assert from 'node:assert/strict';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const legacyRequire = createRequire('/evolution/package.json');
const modernRequire = createRequire('/opt/cloudbr-voip/package.json');
const logicSource = readFileSync(new URL('./cloudbr-interactive.logic.ts',import.meta.url),'utf8');
const { pixPaymentAction,nativeButtonParameters,nativeFlowPayload,nativeFlowEnvelope,nativeInteractiveRelayNodes,diagnosticRelayAttributes } =
  await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(logicSource)).toString('base64'));

for (const [label,req] of [['legacy',legacyRequire],['voip',modernRequire]]) {
  const entry = pathToFileURL(req.resolve('baileys'));
  const lib = await import(entry.href);
  const generate = lib.generateWAMessageFromContent;
  assert.equal(typeof lib.default,'function');
  assert.equal(typeof generate,'function');
  assert.equal(typeof lib.proto.Message.encode,'function');
  const receiver='5511999999999@s.whatsapp.net';
  const sender='5511888888888@s.whatsapp.net';
  const url='https://example.invalid/manager/payment/i/p?a=1&b=2';
  const code='000201010212-test-unchanged-6304CAFE';
  const payment=pixPaymentAction(url);
  const cases=[
    {name:'bank-pix',wrapped:false,buttons:payment.map(b=>({name:'cta_url',buttonParamsJson:nativeButtonParameters(b)}))},
    {name:'reply',wrapped:false,buttons:[{name:'quick_reply',buttonParamsJson:nativeButtonParameters({type:'reply',displayText:'Continuar',id:'af_session_1_next'})}]},
    {name:'copy',wrapped:true,buttons:[{name:'cta_copy',buttonParamsJson:nativeButtonParameters({type:'copy',displayText:'Copiar',copyCode:code})}]},
  ];
  for(const item of cases){
    const payload=nativeFlowPayload({title:'Título personalizado',description:'R$ 25,90',buttons:item.buttons,
      params:item.wrapped?'{}':'{"from":"api","templateId":"fixture"}',version:item.wrapped?1:undefined});
    const envelope=nativeFlowEnvelope(payload,item.wrapped);
    const msg=generate(receiver,envelope,{userJid:sender,messageId:'CLOUDBRTEST000001',timestamp:new Date('2026-12-21T12:00:00Z')});
    assert.equal(msg.key.id,'CLOUDBRTEST000001');
    const decoded=lib.proto.Message.decode(lib.proto.Message.encode(msg.message).finish());
    const content=item.wrapped?decoded.viewOnceMessage.message:decoded;
    assert.ok(content.interactiveMessage);
    assert.equal(content.interactiveMessage.body.text,'*Título personalizado*\n\nR$ 25,90\n');
    const buttons=content.interactiveMessage.nativeFlowMessage.buttons;
    assert.equal(buttons.length,item.buttons.length);
    assert.deepEqual(buttons.map(b=>({name:b.name,params:JSON.parse(b.buttonParamsJson)})),
      item.buttons.map(b=>({name:b.name,params:JSON.parse(b.buttonParamsJson)})));
    if(item.name==='bank-pix'){
      assert.ok(!decoded.viewOnceMessage);
      assert.deepEqual(JSON.parse(buttons[0].buttonParamsJson),{display_text:'Abrir e Pagar',url,merchant_url:url});
    }
    assert.equal(nativeInteractiveRelayNodes().filter(n=>n.tag==='biz').length,1);
    console.log(label,item.name,'protobuf contract OK');
  }
  const receive=readFileSync(new URL('Socket/messages-recv.js',entry),'utf8');
  assert.match(receive,/CB:status/);
  assert.match(receive,/handleStatus/);
}
assert.equal(diagnosticRelayAttributes(true,'text','native_flow').encMediaType,'native_flow');
assert.equal(diagnosticRelayAttributes(true,'text','native_flow').additionalAttributes.cloudbr_diag_mediatype,undefined);
const voip=await import(pathToFileURL(modernRequire.resolve('baileys-voip')).href);
const datachannel=await import(pathToFileURL(modernRequire.resolve('node-datachannel')).href);
assert.equal(typeof voip.createCallManager,'function');
assert.equal(typeof voip.createAudioPlayer,'function');
assert.equal(typeof voip.createVideoPlayer,'function');
assert.ok(datachannel);
console.log('VoIP runtime imports and both interactive contracts verified offline.');
