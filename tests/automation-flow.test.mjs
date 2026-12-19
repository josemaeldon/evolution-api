import assert from 'node:assert/strict';
import { test } from 'node:test';

import { matchesAutomationKeyword, nextAutomationNode, parseAutomationDefinition } from '../src/api/services/automation.definition.ts';
import { baileysAutomationReply, parseAutomationButtonId } from '../src/api/services/automation-reply.ts';

const graph = () => ({
  startNodeId: 'start',
  nodes: [
    { id: 'start', kind: 'buttons', title: 'Menu', body: 'Escolha uma opção', x: 40, y: 80, buttons: [{ id: 'yes', label: 'Sim' }, { id: 'no', label: 'Não' }] },
    { id: 'yesEnd', kind: 'text', title: 'Sim', body: 'Você escolheu sim', x: 400, y: 50, buttons: [] },
    { id: 'noEnd', kind: 'text', title: 'Não', body: 'Você escolheu não', x: 400, y: 300, buttons: [] },
  ],
  edges: [
    { source: 'start', buttonId: 'yes', target: 'yesEnd' },
    { source: 'start', buttonId: 'no', target: 'noEnd' },
  ],
});

test('accepts a complete branched flow and preserves each button destination', () => {
  const parsed = parseAutomationDefinition(graph());
  assert.equal(parsed.startNodeId, 'start');
  assert.deepEqual(parsed.edges.map(({ buttonId, target }) => [buttonId, target]), [['yes', 'yesEnd'], ['no', 'noEnd']]);
  assert.equal(nextAutomationNode(parsed, 'start', 'yes')?.id, 'yesEnd');
  assert.equal(nextAutomationNode(parsed, 'start', 'no')?.id, 'noEnd');
  assert.equal(nextAutomationNode(parsed, 'start', 'unknown'), null);
});

test('rejects missing, ambiguous, or invalid button connections', () => {
  const missing = graph();
  missing.edges.pop();
  assert.equal(parseAutomationDefinition(missing), null);
  const duplicate = graph();
  duplicate.edges.push({ source: 'start', buttonId: 'yes', target: 'noEnd' });
  assert.equal(parseAutomationDefinition(duplicate), null);
  const unknown = graph();
  unknown.edges[0].target = 'elsewhere';
  assert.equal(parseAutomationDefinition(unknown), null);
  const tooMany = graph();
  tooMany.nodes[0].buttons.push({ id: 'maybe', label: 'Talvez' }, { id: 'later', label: 'Depois' });
  assert.equal(parseAutomationDefinition(tooMany), null);
});

test('extracts Baileys native reply ID and original message ID', () => {
  const reply = baileysAutomationReply({
    message: { interactiveResponseMessage: { nativeFlowResponseMessage: { paramsJson: '{"id":"af_session_1_yes"}' }, contextInfo: { stanzaId: 'outbound-1' } } },
  });
  assert.deepEqual(reply, { replyId: 'af_session_1_yes', contextMessageId: 'outbound-1' });
  assert.equal(baileysAutomationReply({ message: { conversation: 'Sim' } }).replyId, undefined);
  assert.deepEqual(parseAutomationButtonId('af_session_1_yes'), { sessionId: 'session', step: 1, buttonId: 'yes' });
  assert.equal(parseAutomationButtonId('af_session_1_yes extra'), null);
});

test('accepts finalization only as a boolean and matches keywords exactly', () => {
  assert.equal(parseAutomationDefinition({ ...graph(), finishConversation: true })?.finishConversation, true);
  assert.equal(parseAutomationDefinition({ ...graph(), finishConversation: 'true' }), null);
  assert.equal(matchesAutomationKeyword('  ATENDIMENTO ', 'atendimento'), true);
  assert.equal(matchesAutomationKeyword('quero atendimento', 'atendimento'), false);
  assert.equal(matchesAutomationKeyword('', 'atendimento'), false);
});
