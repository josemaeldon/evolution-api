import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../evolution-manager-v2/src/' + path, import.meta.url), 'utf8');
const css = read('pages/instance/Chat/style.css');
const messages = read('pages/instance/Chat/messages.tsx');
const interactive = read('components/chat-interactive-message.tsx');

function luminance(hex) {
  const channels = hex.slice(1).match(/../g).map((channel) => {
    const value = parseInt(channel, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrast(a, b) {
  const values = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

for (const selector of ['.chat-bubble', '.chat-bubble--outgoing', '.dark .chat-bubble', '.dark .chat-bubble--outgoing']) {
  test(`${selector}: text and controls meet contrast thresholds`, () => {
    const escaped = selector.replaceAll('.', '\\.');
    const rule = css.match(new RegExp('^' + escaped + ' \\{([\\s\\S]*?)\\}', 'm'));
    assert.ok(rule, `Missing ${selector}`);
    const colors = Object.fromEntries([...rule[1].matchAll(/--chat-bubble-([a-z]+): (#[a-f0-9]{6});/g)].map(([, name, value]) => [name, value]));

    for (const surface of ['bg', 'surface', 'hover']) {
      for (const foreground of ['text', 'secondary']) {
        const ratio = contrast(colors[foreground], colors[surface]);
        assert.ok(ratio >= 4.5, `${foreground} on ${surface}: ${ratio.toFixed(2)}`);
      }
      const ratio = contrast(colors.border, colors[surface]);
      assert.ok(ratio >= 3, `border on ${surface}: ${ratio.toFixed(2)}`);
    }
  });
}

test('message bubbles use paired colors and interactive controls do not fade text', () => {
  assert.match(messages, /className="chat-bubble chat-bubble--outgoing /);
  assert.match(messages, /className="chat-bubble rounded-lg /);
  assert.match(messages, /chat-bubble-quote/);
  assert.match(interactive, /<button type="button" className="chat-bubble-action /);
  assert.match(interactive, /<a className="chat-bubble-action /);
  assert.match(interactive, /<div className="chat-bubble-action /);
  assert.match(interactive, /chat-bubble-card/);
  assert.doesNotMatch(interactive, /opacity-\d+|hover:bg-muted/);
});
