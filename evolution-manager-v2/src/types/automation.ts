export type AutomationButton = { id: string; label: string };
export type AutomationNode = {
  id: string;
  kind: "buttons" | "text";
  title: string;
  body: string;
  x: number;
  y: number;
  buttons: AutomationButton[];
};
export type AutomationEdge = { source: string; buttonId: string; target: string };
export type AutomationDefinition = { startNodeId: string; nodes: AutomationNode[]; edges: AutomationEdge[] };
export type AutomationFlow = { id: string; name: string; definition: AutomationDefinition; updatedAt: string };
