import { randomUUID } from 'crypto';

export const diagnosticCases = {
  url: ['url'],
  copy: ['copy'],
  copy_url: ['copy', 'url'],
  url_copy: ['url', 'copy'],
} as const;
export type DiagnosticCase = keyof typeof diagnosticCases;
export const diagnosticOptions = {
  wireType: ['text', 'media'],
  mediaType: ['none', 'native_flow'],
  addressMode: ['pn', 'lid'],
  flowName: ['mixed', 'cta_copy', 'cta_url'],
  flowVersion: [1, 2, 3],
  copyPayload: ['dummy', 'emv'],
  biz: ['on', 'off'],
} as const;
export type DiagnosticOptions = { [K in keyof typeof diagnosticOptions]: (typeof diagnosticOptions)[K][number] };
export const diagnosticDefaults: DiagnosticOptions = {
  wireType: 'text',
  mediaType: 'none',
  addressMode: 'pn',
  flowName: 'mixed',
  flowVersion: 1,
  copyPayload: 'dummy',
  biz: 'on',
};
export function parseDiagnosticOptions(input: unknown): DiagnosticOptions | undefined {
  if (input === undefined) return { ...diagnosticDefaults };
  if (!input || typeof input !== 'object' || Array.isArray(input)) return;
  const candidate = { ...diagnosticDefaults, ...input };
  if (Object.keys(candidate).some((key) => !Object.prototype.hasOwnProperty.call(diagnosticOptions, key))) return;
  for (const [key, values] of Object.entries(diagnosticOptions)) {
    if (!(values as readonly unknown[]).includes(candidate[key])) return;
  }
  return candidate;
}
type Trace = { kind: string; at: number; type?: string; error?: string };
type Run = {
  id: string;
  instanceId: string;
  scenario: DiagnosticCase;
  envelope: 'wrapped' | 'direct';
  options: DiagnosticOptions;
  createdAt: number;
  messageId?: string;
  addressing?: string;
  events: Trace[];
};
const runs = new Map<string, Run>();
const index = new Map<string, string>();
const ttl = 60 * 60 * 1000;
function remove(run: Run) {
  runs.delete(run.id);
  if (run.messageId) index.delete(run.instanceId + ':' + run.messageId);
}
function prune() {
  for (const run of runs.values()) if (Date.now() - run.createdAt > ttl) remove(run);
}
export function startDiagnostic(
  instanceId: string,
  scenario: DiagnosticCase,
  envelope: Run['envelope'],
  options: DiagnosticOptions = diagnosticDefaults,
) {
  prune();
  if (
    runs.size >= 1000 ||
    [...runs.values()].filter((r) => r.instanceId === instanceId && Date.now() - r.createdAt < 60000).length >= 8
  )
    return undefined;
  const run: Run = {
    id: randomUUID(),
    instanceId,
    scenario,
    envelope,
    options: { ...options },
    createdAt: Date.now(),
    events: [],
  };
  runs.set(run.id, run);
  return run;
}
export function getDiagnostic(instanceId: string, id: string) {
  prune();
  const run = runs.get(id);
  return run?.instanceId === instanceId ? run : undefined;
}
export function diagnosticTitle(id: string) {
  return 'Diagnóstico CloudBR ' + id;
}
export function diagnosticFromBody(instanceId: string, body?: string | null) {
  const match = body?.match(/^\*Diagnóstico CloudBR ([0-9a-f-]{36})\*/);
  return match ? getDiagnostic(instanceId, match[1]) : undefined;
}
export function addDiagnosticEvent(run: Run, kind: string, type?: string, error?: string) {
  if (run.events.length < 100)
    run.events.push({ kind, at: Date.now(), ...(type ? { type } : {}), ...(error ? { error } : {}) });
}
export function bindDiagnostic(run: Run, messageId: string, addressing: string) {
  if (run.messageId) return;
  run.messageId = messageId;
  run.addressing = addressing;
  index.set(run.instanceId + ':' + messageId, run.id);
  addDiagnosticEvent(run, 'relay');
}
export function traceDiagnostic(
  instanceId: string,
  messageId: string | null | undefined,
  kind: string,
  type?: string,
  error?: string,
) {
  if (!messageId) return;
  const id = index.get(instanceId + ':' + messageId);
  const run = id ? getDiagnostic(instanceId, id) : undefined;
  if (run) addDiagnosticEvent(run, kind, type, error);
}
