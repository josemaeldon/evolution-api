import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// Guard provider call sites: generic copy buttons and diagnostic tests remain supported.
for (const file of ['sicoob-pix.service.ts', 'external-pix.service.ts']) {
  test(file + ' sends only the payment URL button', () => {
    const source = readFileSync(new URL('../src/api/services/' + file, import.meta.url), 'utf8');
    const calls = [...source.matchAll(/sendMessageController\.sendButtons\s*\([\s\S]*?buttons:\s*\[([\s\S]*?)\]/g)];
    assert.equal(calls.length, 1);
    const buttons = calls[0][1];
    assert.equal([...buttons.matchAll(/type:\s*'url'/g)].length, 1);
    assert.equal([...buttons.matchAll(/type\s*:/g)].length, 1);
    assert.match(buttons, /displayText:\s*'Abrir e Pagar'/);
    assert.match(buttons, /url:\s*paymentUrl/);
    assert.doesNotMatch(buttons, /copyCode|cta_copy|type:\s*'copy'/);
  });
}
