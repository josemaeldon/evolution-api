export type AutomationButton = { id: string; label: string };
export type AutomationNode = {
  id: string;
  kind: 'buttons' | 'text';
  title: string;
  body: string;
  x: number;
  y: number;
  buttons: AutomationButton[];
};
export type AutomationEdge = { source: string; buttonId: string; target: string };
export type AutomationDefinition = {
  startNodeId: string;
  nodes: AutomationNode[];
  edges: AutomationEdge[];
  finishConversation: boolean;
};

const validId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value);

export function parseAutomationDefinition(value: unknown): AutomationDefinition | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (!validId(raw.startNodeId) || !Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) return null;
  if (raw.finishConversation !== undefined && typeof raw.finishConversation !== 'boolean') return null;
  if (!raw.nodes.length || raw.nodes.length > 50 || raw.edges.length > 150) return null;
  const nodes: AutomationNode[] = [];
  const nodeIds = new Set<string>();
  for (const item of raw.nodes) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const node = item as Record<string, unknown>;
    if (
      !validId(node.id) ||
      nodeIds.has(node.id) ||
      typeof node.kind !== 'string' ||
      !['buttons', 'text'].includes(node.kind)
    )
      return null;
    if (typeof node.title !== 'string' || node.title.length > 60) return null;
    if (typeof node.body !== 'string' || node.body.length > 4096) return null;
    if (
      typeof node.x !== 'number' ||
      typeof node.y !== 'number' ||
      !Number.isFinite(node.x) ||
      !Number.isFinite(node.y)
    )
      return null;
    if (Math.abs(node.x) > 20000 || Math.abs(node.y) > 20000) return null;
    const kind = node.kind as AutomationNode['kind'];
    if (!Array.isArray(node.buttons)) return null;
    if (
      kind === 'buttons' &&
      (!node.title.trim() ||
        !node.body.trim() ||
        node.body.length + node.title.length + 2 > 1024 ||
        node.buttons.length < 1 ||
        node.buttons.length > 3)
    )
      return null;
    if (kind === 'text' && (!node.body.trim() || node.buttons.length)) return null;
    const buttons: AutomationButton[] = [];
    const buttonIds = new Set<string>();
    const labels = new Set<string>();
    for (const itemButton of node.buttons) {
      if (!itemButton || typeof itemButton !== 'object' || Array.isArray(itemButton)) return null;
      const button = itemButton as Record<string, unknown>;
      if (!validId(button.id) || buttonIds.has(button.id) || typeof button.label !== 'string') return null;
      const label = button.label.trim();
      if (!label || label.length > 20 || labels.has(label.toLocaleLowerCase())) return null;
      buttonIds.add(button.id);
      labels.add(label.toLocaleLowerCase());
      buttons.push({ id: button.id as string, label });
    }
    nodeIds.add(node.id as string);
    nodes.push({
      id: node.id as string,
      kind,
      title: node.title.trim(),
      body: node.body.trim(),
      x: node.x,
      y: node.y,
      buttons,
    });
  }
  if (!nodeIds.has(raw.startNodeId as string)) return null;
  const edges: AutomationEdge[] = [];
  const sourceButtons = new Set<string>();
  for (const item of raw.edges) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const edge = item as Record<string, unknown>;
    if (!validId(edge.source) || !validId(edge.buttonId) || !validId(edge.target)) return null;
    const source = nodes.find((node) => node.id === edge.source);
    if (!source?.buttons.some((button) => button.id === edge.buttonId) || !nodeIds.has(edge.target as string))
      return null;
    const key = `${edge.source}:${edge.buttonId}`;
    if (sourceButtons.has(key)) return null;
    sourceButtons.add(key);
    edges.push({ source: edge.source as string, buttonId: edge.buttonId as string, target: edge.target as string });
  }
  if (nodes.some((node) => node.buttons.some((button) => !sourceButtons.has(`${node.id}:${button.id}`)))) return null;
  return { startNodeId: raw.startNodeId as string, nodes, edges, finishConversation: raw.finishConversation === true };
}

export function nextAutomationNode(
  definition: AutomationDefinition,
  currentNodeId: string,
  buttonId: string,
): AutomationNode | null {
  const current = definition.nodes.find((node) => node.id === currentNodeId);
  if (!current?.buttons.some((button) => button.id === buttonId)) return null;
  const edge = definition.edges.find((item) => item.source === currentNodeId && item.buttonId === buttonId);
  return definition.nodes.find((node) => node.id === edge?.target) || null;
}

export function matchesAutomationKeyword(text: string | undefined, keyword: string | null): boolean {
  return Boolean(
    text?.trim() && keyword && text.trim().toLocaleLowerCase('pt-BR') === keyword.toLocaleLowerCase('pt-BR'),
  );
}
