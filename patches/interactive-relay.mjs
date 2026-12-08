// Version-scoped Baileys relay compatibility patch. Run after patch-package.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = new URL('../node_modules/baileys/', import.meta.url);
const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
if (pkg.version !== '7.0.0-rc14') throw new Error('Review interactive relay patch for Baileys ' + pkg.version);
const path = fileURLToPath(new URL('lib/Socket/messages-send.js', root));
let source = readFileSync(path, 'utf8');
const marker = '// CloudBR native-flow retry metadata';
if (!source.includes(marker)) {
  const anchor = /^(\s*)if \(additionalNodes && additionalNodes\.length > 0\) \{/m;
  const matches = [...source.matchAll(new RegExp(anchor.source, 'gm'))];
  if (matches.length !== 1) throw new Error('Unexpected Baileys relay implementation; review patch');
  source = source.replace(anchor, (whole, indent) => [
    indent + marker,
    indent + 'const nativeFlow = normalizeMessageContent(message)?.interactiveMessage?.nativeFlowMessage;',
    indent + 'if (nativeFlow?.buttons?.length && !additionalNodes?.some(node => node.tag === "biz")) {',
    indent + '    const first = nativeFlow.buttons[0]?.name;',
    indent + '    const biz = first === "payment_info" || first === "review_and_pay"',
    indent + '        ? { tag: "biz", attrs: { native_flow_name: first === "review_and_pay" ? "order_details" : first } }',
    indent + '        : { tag: "biz", attrs: {}, content: [{ tag: "interactive", attrs: { type: "native_flow", v: "1" }, content: [{ tag: "native_flow", attrs: { v: "9", name: "mixed" } }] }] };',
    indent + '    additionalNodes = [...(additionalNodes || []), biz];',
    indent + '}',
    indent + 'if (nativeFlow?.buttons?.length) {',
    indent + '    logger.debug({ msgId, retry: isRetryResend, buttonCount: nativeFlow.buttons.length }, "CloudBR native-flow relay");',
    indent + '}',
    whole
  ].join('\n'));
  writeFileSync(path, source);
}
console.log('CloudBR Baileys native-flow relay treatment applied');
