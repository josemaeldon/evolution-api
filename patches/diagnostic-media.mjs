import { readFileSync, writeFileSync } from 'node:fs';
const root = new URL('../node_modules/baileys/', import.meta.url);
const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
if (pkg.version !== '7.0.0-rc14') throw new Error('Review diagnostic media patch for Baileys ' + pkg.version);
const file = new URL('lib/Socket/messages-send.js', root);
let src = readFileSync(file, 'utf8');
const anchor = 'const mediaType = getMediaType(message);';
if (!src.includes('// CloudBR diagnostic-only media override')) {
  if (src.split(anchor).length !== 2) throw new Error('Unexpected Baileys media classifier');
  src = src.replace(anchor, `// CloudBR diagnostic-only media override
            const diagnosticMediaType = additionalAttributes?.cloudbr_diag_mediatype;
            if (additionalAttributes && Object.prototype.hasOwnProperty.call(additionalAttributes, 'cloudbr_diag_mediatype')) {
                additionalAttributes = { ...additionalAttributes };
                delete additionalAttributes.cloudbr_diag_mediatype;
            }
            const mediaType = diagnosticMediaType === 'native_flow' && normalizeMessageContent(message)?.interactiveMessage?.nativeFlowMessage
                ? 'native_flow' : getMediaType(message);`);
  writeFileSync(file, src);
}
