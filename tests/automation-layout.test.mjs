import assert from 'node:assert/strict';
import test from 'node:test';

import { flowBounds, organizeFlow } from '../evolution-manager-v2/src/pages/instance/Automation/layout.ts';

const buttons = (id, count = 1) => ({
  id,
  kind: 'buttons',
  title: id,
  body: 'Escolha',
  x: 0,
  y: 0,
  buttons: Array.from({ length: count }, (_, index) => ({ id: `${id}-${index}`, label: `Opção ${index}` })),
});
const text = (id) => ({ id, kind: 'text', title: id, body: 'Fim', x: 0, y: 0, buttons: [] });

test('organizes branches by distance from the start without changing connections', () => {
  const definition = {
    startNodeId: 'start',
    nodes: [buttons('start', 2), text('right'), text('left')],
    edges: [
      { source: 'start', buttonId: 'start-1', target: 'right' },
      { source: 'start', buttonId: 'start-0', target: 'left' },
    ],
  };
  const organized = organizeFlow(definition);
  const byId = Object.fromEntries(organized.nodes.map((node) => [node.id, node]));
  assert.equal(byId.start.x, 80);
  assert.equal(byId.left.x, byId.right.x);
  assert.ok(byId.left.y < byId.right.y);
  assert.deepEqual(organized.edges, definition.edges);
  assert.equal(organized.startNodeId, definition.startNodeId);
  assert.ok(flowBounds(organized.nodes).width > 280);
});

test('keeps cycles finite and places disconnected steps after the connected flow', () => {
  const definition = {
    startNodeId: 'start',
    nodes: [buttons('start'), buttons('next'), text('unconnected')],
    edges: [
      { source: 'start', buttonId: 'start-0', target: 'next' },
      { source: 'next', buttonId: 'next-0', target: 'start' },
    ],
  };
  const organized = organizeFlow(definition);
  const byId = Object.fromEntries(organized.nodes.map((node) => [node.id, node]));
  assert.ok(byId.next.x > byId.start.x);
  assert.ok(byId.unconnected.x > byId.next.x);
  assert.ok(organized.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y)));
});
