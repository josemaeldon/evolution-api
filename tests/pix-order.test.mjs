import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
const require = createRequire(import.meta.url);
const { buildPixOrderParameters } = require('../dist/utils/pix-order.js');
test('dynamic Pix order preserves provider code and exact amount with payment link', () => {
  const code = '000201-test-provider-code';
  const url = 'https://example.com/pay/123';
  const result = buildPixOrderParameters({ referenceId: '123', amount: '1500.01', merchantName: 'Loja', key: '12345678000199' }, 'Mensalidade', code, url);
  assert.equal(result.payment_type, 'br');
  assert.equal(result.reference_id, '123');
  assert.equal(result.total_amount.value, 150001);
  assert.equal(result.order.subtotal.value, 150001);
  assert.equal(result.order.items[0].name, 'Mensalidade');
  assert.equal(result.payment_settings[0].pix_dynamic_code.code, code);
  assert.equal(result.payment_settings[0].pix_dynamic_code.key_type, 'CNPJ');
  assert.equal(result.payment_settings[1].payment_link.uri, url);
});
test('provider without key does not fabricate one', () => {
  const result = buildPixOrderParameters({ referenceId: '123', amount: '1.00', merchantName: 'Loja' }, 'Pix', 'code', 'https://example.com/pay');
  assert.equal('key' in result.payment_settings[0].pix_dynamic_code, false);
});
