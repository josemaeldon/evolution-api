import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';

const source = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');
const logic=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(source('src/api/services/cloudbr-interactive.logic.ts'))).toString('base64'));
for (const file of ['sicoob-pix.service.ts', 'external-pix.service.ts']) {
  test(file + ' sends exactly one payment URL action through the shared contract', () => {
    const text = source('src/api/services/' + file);
    assert.equal([...text.matchAll(/sendMessageController\.sendButtons\s*\(/g)].length,1);
    assert.match(text,/sendMessageController\.sendButtons\s*\([\s\S]*?buttons:\s*pixPaymentAction\(paymentUrl\)/);
    const url='https://example.invalid/manager/payment/instance/payment';
    assert.deepEqual(logic.pixPaymentAction(url),[{type:'url',displayText:'Abrir e Pagar',url}]);
  });
}
test('native Pix URL retains title, one action, merchant_url and exact URL without a wrapped copy button',()=>{
  const url='https://example.invalid/manager/payment/instance/payment?a=1&b=2';
  const action=logic.pixPaymentAction(url)[0];
  const payload=logic.nativeFlowPayload({title:'Contribuição',description:'R$ 12,34',
    buttons:[{name:'cta_url',buttonParamsJson:logic.nativeButtonParameters(action)}],params:'{"from":"api"}'});
  const message=logic.nativeFlowEnvelope(payload,false);
  assert.equal(message.viewOnceMessage,undefined);
  const flow=message.interactiveMessage.nativeFlowMessage;
  assert.equal(flow.buttons.length,1);
  assert.equal(flow.buttons[0].name,'cta_url');
  assert.deepEqual(JSON.parse(flow.buttons[0].buttonParamsJson),{display_text:'Abrir e Pagar',url,merchant_url:url});
  assert.equal(message.interactiveMessage.body.text,'*Contribuição*\n\nR$ 12,34\n');
  const nodes=logic.nativeInteractiveRelayNodes();
  assert.deepEqual(nodes,[{tag:'biz',attrs:{},content:[{tag:'interactive',attrs:{type:'native_flow',v:'1'},content:[{tag:'native_flow',attrs:{v:'9',name:'mixed'}}]}]}]);
});
test('copy/reply actions keep exact parameters, wrappers and diagnostic options are version specific',()=>{
  const code='000201010212...6304CAFE';
  const copy={name:'cta_copy',buttonParamsJson:logic.nativeButtonParameters({type:'copy',displayText:'Copiar',copyCode:code})};
  const reply={name:'quick_reply',buttonParamsJson:logic.nativeButtonParameters({type:'reply',displayText:'Continuar',id:'af_session_1_next'})};
  const wrapped=logic.nativeFlowEnvelope(logic.nativeFlowPayload({title:'Teste',buttons:[copy],params:'{}',version:1}),true);
  assert.equal(wrapped.viewOnceMessage.message.messageContextInfo.deviceListMetadataVersion,2);
  assert.equal(JSON.parse(wrapped.viewOnceMessage.message.interactiveMessage.nativeFlowMessage.buttons[0].buttonParamsJson).copy_code,code);
  assert.equal(JSON.parse(reply.buttonParamsJson).id,'af_session_1_next');
  assert.deepEqual(logic.diagnosticRelayAttributes(false,'text','native_flow'),{additionalAttributes:{type:'text',cloudbr_diag_mediatype:'native_flow'}});
  assert.deepEqual(logic.diagnosticRelayAttributes(true,'text','native_flow'),{additionalAttributes:{type:'text'},encMediaType:'native_flow'});
});
