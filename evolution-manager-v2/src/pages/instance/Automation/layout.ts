import type { AutomationDefinition, AutomationNode } from "@/types/automation";

export const NODE_WIDTH = 280;

export function nodeHeight(node: AutomationNode) {
  return 104 + (node.kind === "buttons" ? node.buttons.length * 40 : 40);
}

export function flowBounds(nodes: AutomationNode[]) {
  const left = Math.min(...nodes.map((node) => node.x));
  const top = Math.min(...nodes.map((node) => node.y));
  const right = Math.max(...nodes.map((node) => node.x + NODE_WIDTH));
  const bottom = Math.max(...nodes.map((node) => node.y + nodeHeight(node)));
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

export function organizeFlow(definition: AutomationDefinition): AutomationDefinition {
  const byId = new Map(definition.nodes.map((node) => [node.id, node]));
  const edges = new Map(definition.edges.map((edge) => [`${edge.source}:${edge.buttonId}`, edge.target]));
  const destinations = new Map(
    definition.nodes.map((node) => [node.id, node.buttons.map((button) => edges.get(`${node.id}:${button.id}`)).filter((id): id is string => Boolean(id))]),
  );

  const depths = new Map<string, number>();
  const visitOrder: string[] = [];
  let nextRootDepth = 0;
  for (const root of [definition.startNodeId, ...definition.nodes.map((node) => node.id)]) {
    if (!byId.has(root) || depths.has(root)) continue;
    const queue = [root];
    depths.set(root, nextRootDepth);
    for (let index = 0; index < queue.length; index++) {
      const source = queue[index];
      visitOrder.push(source);
      for (const target of destinations.get(source) || []) {
        if (!byId.has(target) || depths.has(target)) continue;
        depths.set(target, depths.get(source)! + 1);
        queue.push(target);
      }
    }
    nextRootDepth = Math.max(...depths.values()) + 1;
  }

  const columnBottom = new Map<number, number>();
  const positions = new Map<string, { x: number; y: number }>();
  for (const id of visitOrder) {
    const depth = depths.get(id) || 0;
    const y = columnBottom.get(depth) || 80;
    columnBottom.set(depth, y + nodeHeight(byId.get(id)!) + 64);
    positions.set(id, { x: 80 + depth * 360, y });
  }
  return {
    ...definition,
    nodes: definition.nodes.map((node) => ({ ...node, ...positions.get(node.id)! })),
  };
}
