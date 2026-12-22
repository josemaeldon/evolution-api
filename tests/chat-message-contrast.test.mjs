import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { stripTypeScriptTypes } from 'node:module';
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

test('status mention notification has a readable card in both directions, including wrapped history', async () => {
  const { getStatusMention, statusMentionLabel, findMentionedStatus } = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('pages/instance/Chat/status-mention.ts'))).toString('base64'));
  // Original WhatsApp shape with synthetic identifiers; context metadata is not rendered.
  const payload = {
    messageContextInfo: { messageSecret: 'not-user-content' },
    statusMentionMessage: { message: { protocolMessage: {
      key: { id: 'example-status-id', fromMe: true, remoteJid: 'status@broadcast', participant: 'status_me' }, type: 25,
    } } },
  };
  const reference = { id: 'example-status-id', fromMe: true, participant: 'status_me' };
  assert.deepEqual(getStatusMention(payload), { reference });
  assert.deepEqual(getStatusMention(JSON.stringify(payload)), { reference });
  assert.deepEqual(getStatusMention({ ephemeralMessage: { message: payload } }), { reference });
  assert.deepEqual(getStatusMention({ statusMentionMessage: {} }), { reference: null });
  assert.deepEqual(getStatusMention({}, 'statusMentionMessage'), { reference: null });
  assert.equal(getStatusMention({ protocolMessage: payload.statusMentionMessage.message.protocolMessage }), null);
  assert.equal(getStatusMention({ conversation: 'Olá' }), null);
  assert.equal(statusMentionLabel(true), 'Você mencionou este contato em um status.');
  assert.equal(statusMentionLabel(false), 'Você foi mencionado em um status.');
  const now = Date.parse('2026-12-21T20:00:00Z');
  const status = { key: { ...reference, remoteJid: 'status@broadcast', participant: '5591999999999@s.whatsapp.net' },
    messageTimestamp: now / 1000 - 60, message: { imageMessage: {} } };
  const other = { ...status, key: { ...status.key, id: 'wrong-id' } };
  const incoming = { ...status, key: { ...status.key, fromMe: false } };
  const expired = { ...status, messageTimestamp: now / 1000 - 86400 };
  assert.equal(findMentionedStatus([other, incoming, expired, status], reference, now), status);
  assert.equal(findMentionedStatus([expired, other, incoming], reference, now), undefined);
  assert.equal(findMentionedStatus([status, status], reference, now), undefined);
  assert.equal(findMentionedStatus([status], { ...reference, participant: 'another@s.whatsapp.net' }, now), undefined);
  assert.equal(findMentionedStatus([status], { ...reference, participant: '5591999999999:1@s.whatsapp.net' }, now), status);
  assert.equal(findMentionedStatus([{ ...status, key: { ...status.key, remoteJid: 'another@s.whatsapp.net' } }], reference, now), undefined);
  assert.match(messages, /case "statusMentionMessage":\s+return <StatusMentionContent/);
  assert.match(messages, /enabled: view &&/);
  assert.match(messages, /Ver status original/);
  assert.match(messages, /remoteJid: "status@broadcast", fromMe: reference!/);
  assert.match(messages, /offset: 2, page: 1/);
  assert.match(messages, /getStatusMention\(quoted\)/);
});

test('real-time events are scoped and accept batched messages, aliases and device JIDs', async () => {
  const { realtimeItems, matchesRealtimeChat } = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('pages/instance/Chat/realtime.ts'))).toString('base64'));
  const msg = { key: { id: 'm1', remoteJid: '123456789@lid', remoteJidAlt: '5591999999999@s.whatsapp.net' } };
  assert.deepEqual(realtimeItems({ instance: 'alpha', data: [msg, msg] }, 'alpha'), [msg, msg]);
  assert.deepEqual(realtimeItems({ instance: 'alpha', data: msg }, 'alpha'), [msg]);
  assert.deepEqual(realtimeItems({ instance: 'other', data: msg }, 'alpha'), []);
  assert.deepEqual(realtimeItems(undefined, 'alpha'), []);
  assert.equal(matchesRealtimeChat(msg.key, '5591999999999:2@s.whatsapp.net'), true);
  assert.equal(matchesRealtimeChat(msg.key, '123456789@lid'), true);
  assert.equal(matchesRealtimeChat(msg.key, '123456789@g.us'), false);
  assert.equal(matchesRealtimeChat(undefined, undefined), false);
});

test('manager previews bypass the serialized history queue without duplicating public sends', () => {
  const provider = readFileSync(new URL('../src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts', import.meta.url), 'utf8');
  const ws = readFileSync(new URL('../src/api/integrations/event/websocket/websocket.controller.ts', import.meta.url), 'utf8');
  const preview = provider.indexOf("'manager.message.received'");
  assert.ok(preview > 0 && preview < provider.indexOf('this.eventProcessingQueue = this.eventProcessingQueue.then'));
  assert.match(provider, /incoming\?\.type === 'notify' && !incoming.requestId/);
  assert.match(provider, /await \(async \(\) => \{\s+if \(isVideo/);
  assert.match(ws, /this\.socket\.to\(`manager:\$\{instanceName\}`\)\.emit\(event, \{ instance: instanceName, data \}\)/);
  assert.match(messages, /managerPending: message\.managerPending && !stored/);
  assert.match(messages, /!\(message as RealtimeMessage\)\.managerPending/);
  assert.match(messages, /socket\.on\("manager\.message\.persisted"/);
});

test('typing sends immediately to valid chat JIDs and restores subscriptions after reconnect', () => {
  const presence = read('pages/instance/Chat/use-chat-presence.ts');
  const socket = read('services/websocket/socket.ts');
  const provider = readFileSync(new URL('../src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts', import.meta.url), 'utf8');
  assert.match(socket, /transports: \["polling", "websocket"\]/);
  assert.match(socket, /reconnectionAttempts: Infinity/);
  assert.doesNotMatch(socket, /unavailableSockets/);
  assert.match(presence, /socket\.on\("connect", subscribe\)/);
  assert.match(presence, /socket\.on\("manager\.presence\.update"/);
  assert.match(presence, /presence, delay: 0/);
  assert.match(presence, /setTimeout\(stopTyping, 3000\)/);
  const send = provider.slice(provider.indexOf('public async sendPresence(data:'), provider.indexOf('public async setPresence(data:'));
  assert.ok(send.indexOf('await this.client.sendPresenceUpdate(data.presence, sender)') < send.indexOf('this.whatsappNumber'));
  assert.match(messages, /className="chat-typing-bubble/);
});

test('hydrated template messages preserve visible text, formatting and paragraph breaks without metadata', async () => {
  const { getTemplateMessage, templateMessageText } = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(read('pages/instance/Chat/template-message.ts'))).toString('base64'));
  const body = 'Como você recebeu sua compra, encerramos a conversa com o motorista.\n\nMuito obrigado.';
  const payload = {
    templateMessage: {
      templateId: 'synthetic-id',
      contextInfo: { dataSharingContext: { parameters: [{ stringData: 'not-user-content' }] } },
      hydratedTemplate: { hydratedTitleText: '', hydratedContentText: body, hydratedButtons: [] },
    },
    messageContextInfo: { deviceListMetadata: { recipientKeyHash: 'synthetic-key' } },
  };
  const expected = { title: '', body, footer: '', buttons: [] };
  assert.deepEqual(getTemplateMessage(payload), expected);
  assert.deepEqual(getTemplateMessage(JSON.stringify(payload)), expected);
  assert.deepEqual(getTemplateMessage({ ephemeralMessage: { message: { viewOnceMessageV2: { message: payload } } } }), expected);
  assert.deepEqual(getTemplateMessage(payload.templateMessage, 'templateMessage'), expected);
  assert.equal(templateMessageText(payload), body);
  assert.deepEqual(getTemplateMessage({ templateMessage: null }), { title: '', body: '', footer: '', buttons: [] });
  assert.equal(getTemplateMessage({ conversation: 'normal' }), null);
  assert.equal(getTemplateMessage({ interactiveMessage: { body: { text: 'Pix' } } }), null);
  assert.equal(templateMessageText({ templateMessage: { hydratedTemplate: { hydratedContentText: {} } } }), '');

  const structured = { templateMessage: { hydratedFourRowTemplate: {
    hydratedTitleText: '*Entrega*', hydratedContentText: body, hydratedFooterText: 'Equipe',
    hydratedButtons: [
      { urlButton: { displayText: 'Acompanhar', url: 'https://example.com/tracking' } },
      { quickReplyButton: { displayText: 'Confirmar', id: 'private-action-id' } },
      { callButton: { displayText: 'Ligar', phoneNumber: '000000' } },
      { urlButton: { displayText: 'Inválido', url: 'javascript:alert(1)' } },
      { urlButton: { displayText: '', url: 'https://example.com' } },
    ],
  } } };
  assert.deepEqual(getTemplateMessage(structured), {
    title: '*Entrega*', body, footer: 'Equipe',
    buttons: [
      { label: 'Acompanhar', url: 'https://example.com/tracking' },
      { label: 'Confirmar' }, { label: 'Ligar' }, { label: 'Inválido' },
    ],
  });
  assert.equal(templateMessageText(structured), '*Entrega*\n\n' + body + '\n\nEquipe');
  assert.match(messages, /const template = getTemplateMessage\(message\.message, messageType\);/);
  const renderer = read('pages/instance/Chat/template-message-content.tsx');
  const embed = read('pages/instance/EmbedChatMessage/Messages/message-renderer.tsx');
  const embedQuote = read('pages/instance/EmbedChatMessage/Messages/quoted-message.tsx');
  assert.match(messages, /if \(template\) return <TemplateMessageContent template=\{template\}/);
  assert.match(embed, /const template = getTemplateMessage\(message\.message, message\.messageType\);/);
  assert.match(embed, /if \(template\) return <TemplateMessageContent template=\{template\}/);
  assert.match(renderer, /<WhatsAppFormattedText text=\{template\.body\}/);
  assert.match(embedQuote, /templateMessageText\(quotedMessage\.message, quotedMessage\.messageType\)/);
  assert.doesNotMatch(messages, /Unknown message type:|JSON\.stringify\(message\.message, null, 2\)/);
  assert.doesNotMatch(embed, /JSON\.stringify\(message\.message\)/);
  assert.match(messages, /templateMessageText\(content, message\.messageType\)/);
  assert.match(messages, /templateMessageText\(quoted\)/);
  assert.match(renderer, /Mensagem de modelo — conteúdo indisponível/);
});


test('Manager releases use distinct script paths and index pages disable stale caching', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'cloudbr-assets-'));
  const script = readFileSync(new URL('../manager/localize-assets.mjs', import.meta.url), 'utf8');
  try {
    const path = join(tmp, 'localize-assets.mjs');
    const build = join(tmp, 'dist');
    const assets = join(build, 'assets');
    mkdirSync(assets, { recursive: true });
    writeFileSync(path, script);
    function release(source) {
      writeFileSync(join(build, 'index.html'), '<script type="module" src="/assets/index-vitehash.js"></script>');
      writeFileSync(join(assets, 'index-vitehash.js'), source);
      writeFileSync(join(assets, 'chunk.js'), 'import "./index-vitehash.js";');
      execFileSync(process.execPath, [path]);
      const index = readFileSync(join(build, 'index.html'), 'utf8');
      const name = index.match(/index-local-assets-[a-f0-9]{12}\.js/)?.[0];
      assert.ok(name);
      assert.ok(readdirSync(assets).includes(name));
      assert.equal(readFileSync(join(assets, name), 'utf8'), source);
      assert.match(readFileSync(join(assets, 'chunk.js'), 'utf8'), new RegExp(name.replace('.', '\\.')));
      // Re-running localization does not delete the already localized bundle.
      execFileSync(process.execPath, [path]);
      assert.equal(readFileSync(join(assets, name), 'utf8'), source);
      return name;
    }
    assert.notEqual(release('export const oldVersion = 1;'), release('export const newVersion = 2;'));
    const views = readFileSync(new URL('../src/api/routes/view.router.ts', import.meta.url), 'utf8');
    const router = readFileSync(new URL('../src/api/routes/index.router.ts', import.meta.url), 'utf8');
    assert.match(views, /setHeaders:[\s\S]+filePath === indexPath[\s\S]+no-cache, no-store, must-revalidate/);
    assert.match(views, /no-cache, no-store, must-revalidate'\);\s+res\.sendFile\(indexPath\)/);
    assert.match(router, /no-cache, no-store, must-revalidate'\);\s+return res\.sendFile\(managerIndex\)/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
