export type AutomationButton = { id: string; label: string };
export type AutomationNode = {
  id: string;
  kind: "buttons" | "text" | "message" | "input" | "condition" | "set" | "handoff";
  variable?: string;
  value?: string;
  operator?: "equals" | "contains" | "exists";
  departmentId?: string;
  title: string;
  body: string;
  x: number;
  y: number;
  buttons: AutomationButton[];
};
export type AutomationEdge = { source: string; buttonId: string; target: string };
export type AutomationDefinition = { startNodeId: string; nodes: AutomationNode[]; edges: AutomationEdge[]; finishConversation?: boolean };
export type AutomationFlow = { id: string; name: string; definition: AutomationDefinition; updatedAt: string };
export type AutomationSettings = { defaultFlowId: string | null; triggerMode: "off" | "new_conversation" | "keyword"; keyword: string | null };
