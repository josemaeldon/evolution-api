import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

import { proto } from 'baileys';

const require = createRequire(import.meta.url);
const { BaileysStartupService } = require('../dist/api/integrations/channel/whatsapp/whatsapp.baileys.service.js');
const { createPixCharge } = require('../dist/utils/pix.js');

test('PIX copy code and payment URL remain intact in the same message', async () => {
  const service = Object.create(BaileysStartupService.prototype);
  service.mapType = new Map([['copy', 'cta_copy'], ['url', 'cta_url']]);
  service.sendMessageWithTyping = async (_number, message) => message;
  service.textMessage = async () => { assert.fail('Successful interactive send must not send a text fallback'); };

  const code = createPixCharge({
    key: '123e4567-e12b-12d1-a456-426655440000',
    amount: '25.00',
    merchantName: 'Loja',
    merchantCity: 'Belem',
  }).code;
  const url = 'https://pagamentos.example.com/cobranca/123';
  const message = await service.buttonMessage({
    number: '5511888888888',
    title: 'Pague com Pix',
    buttons: [
      { type: 'copy', displayText: 'Copiar código Pix', copyCode: code },
      { type: 'url', displayText: 'Ver pagamento', url },
    ],
  });
  const decoded = proto.Message.decode(proto.Message.encode(message).finish());
  const wrapped = decoded.viewOnceMessage.message;
  assert.equal(wrapped.messageContextInfo.deviceListMetadataVersion, 2);
  assert.equal(wrapped.interactiveMessage.header.hasMediaAttachment, false);
  assert.equal(wrapped.interactiveMessage.nativeFlowMessage.messageVersion, 1);
  const buttons = wrapped.interactiveMessage.nativeFlowMessage.buttons;
  assert.deepEqual(buttons.map((button) => button.name), ['cta_copy', 'cta_url']);
  assert.equal(JSON.parse(buttons[0].buttonParamsJson).copy_code, code);
  assert.equal(JSON.parse(buttons[1].buttonParamsJson).url, url);
});

 test('copy button uses plain text only if interactive sending fails', async () => {
  const service = Object.create(BaileysStartupService.prototype);
  service.mapType = new Map([['copy', 'cta_copy']]);
  Object.defineProperty(service, 'logger', { value: { warn() {} } });
  service.sendMessageWithTyping = async () => { throw new Error('send failed'); };
  service.textMessage = async (data) => data.text;
  const result = await service.buttonMessage({
    number: '5511888888888',
    title: 'Pague com Pix',
    buttons: [{ type: 'copy', displayText: 'Copiar código Pix', copyCode: 'test-code' }],
  });
  assert.match(result, /test-code/);
});

 test('copy relay includes quality control without the bot node', () => {
  const service = Object.create(BaileysStartupService.prototype);
  const nodes = service.interactiveRelayNodes(false, true);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].tag, 'biz');
  assert.equal(nodes[0].attrs.actual_actors, '2');
  assert.equal(nodes[0].attrs.host_storage, '2');
  assert.deepEqual(nodes[0].content[1], { tag: 'quality_control', attrs: { source_type: 'third_party' } });
  assert.equal(service.interactiveRelayNodes()[0].content.length, 1);
});

test('private copy relay puts complete biz metadata before bot node', () => {
  const service = Object.create(BaileysStartupService.prototype);
  const nodes = service.interactiveRelayNodes(true, true);
  assert.deepEqual(nodes.map(node => node.tag), ['biz', 'bot']);
  assert.equal(nodes[0].attrs.actual_actors, '2');
  assert.equal(nodes[0].attrs.host_storage, '2');
  assert.match(nodes[0].attrs.privacy_mode_ts, /^\d+$/);
  assert.deepEqual(nodes[1].attrs, { biz_bot: '1' });
});
