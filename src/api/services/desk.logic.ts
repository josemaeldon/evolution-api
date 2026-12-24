// Pure policy functions shared by the HTTP layer and worker.
export type DeskActor = { role: string; userId?: string };
export type DeskTicketState = { assigneeId: string | null; status: string };
export function normalizeDeskJid(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim().toLowerCase();
  const jid = /^[+\d ().-]+$/.test(raw) ? raw.replace(/\D/g, '') : raw;
  if (/^\d{5,20}$/.test(jid)) return jid + '@s.whatsapp.net';
  return /^\d{5,20}@(s\.whatsapp\.net|lid)$/.test(jid) ? jid : null;
}
export const deskStages = ['new', 'qualified', 'negotiation', 'won', 'lost'] as const;
export const deskAvailability = ['available', 'busy', 'away'] as const;
export function canManageTicket(actor: DeskActor, ticket: DeskTicketState): boolean {
  return (
    actor.role === 'superadmin' || actor.role === 'admin' || Boolean(actor.userId && ticket.assigneeId === actor.userId)
  );
}
export function canClaimTicket(actor: DeskActor, ticket: DeskTicketState): boolean {
  return (
    canManageTicket(actor, ticket) ||
    ((ticket.status === 'waiting' || ticket.status === 'active') && !ticket.assigneeId && !!actor.userId)
  );
}
export function chooseDeskAgent(users: { id: string; load: number }[]): string | null {
  return [...users].sort((a, b) => a.load - b.load || a.id.localeCompare(b.id))[0]?.id || null;
}
export function validDeskDate(value: unknown, now = Date.now()): Date | null {
  if (typeof value !== 'string' || !/(Z|[+-]\d\d:\d\d)$/.test(value)) return null;
  const d = new Date(value);
  return Number.isFinite(d.getTime()) && d.getTime() > now && d.getTime() < now + 366 * 86400000 ? d : null;
}
export function deskMetrics(rows: { openedAt: Date; firstResponseAt: Date | null; closedAt: Date | null }[]) {
  const average = (values: number[]) =>
    values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;
  return {
    firstResponseSeconds: average(
      rows.flatMap((r) =>
        r.firstResponseAt ? [Math.max(0, (r.firstResponseAt.getTime() - r.openedAt.getTime()) / 1000)] : [],
      ),
    ),
    resolutionSeconds: average(
      rows.flatMap((r) => (r.closedAt ? [Math.max(0, (r.closedAt.getTime() - r.openedAt.getTime()) / 1000)] : [])),
    ),
  };
}

// Chat and desk use one lifecycle; the chat only changes the displayed labels.
export const conversationStatuses = ['waiting', 'active', 'closed'] as const;
export type ConversationStatus = (typeof conversationStatuses)[number];
export function isConversationStatus(value: unknown): value is ConversationStatus {
  return typeof value === 'string' && conversationStatuses.includes(value as ConversationStatus);
}
export function canSetConversationStatus(actor: DeskActor, ticket: DeskTicketState | null): boolean {
  if (actor.role === 'admin' || actor.role === 'superadmin') return true;
  return actor.role === 'user' && !!actor.userId && (!ticket?.assigneeId || ticket.assigneeId === actor.userId);
}
export function planConversationStatus(
  ticket: DeskTicketState | null,
  status: ConversationStatus,
  actorId: string | undefined,
  now: Date,
) {
  const reopening = ticket?.status === 'closed' && status !== 'closed';
  const cycle = reopening ? { openedAt: now, firstResponseAt: null, satisfaction: null, stage: 'new' } : {};
  if (status === 'waiting') return { ...cycle, status, assigneeId: null, assignedAt: null, closedAt: null };
  if (status === 'active')
    return {
      ...cycle,
      status,
      assigneeId: reopening ? actorId || null : ticket?.assigneeId || actorId || null,
      ...(!ticket?.assigneeId || reopening || ticket.status !== 'active' ? { assignedAt: now } : {}),
      closedAt: null,
    };
  return { status, closedAt: now };
}

// Explicit human confirmation is separate from automatic assignment and status.
export type ChatAttendance = DeskTicketState & { chatOpenedBy?: string | null; chatOpenedAt?: Date | null };
export const chatActorId = (actor: DeskActor) => actor.userId || (actor.role === 'superadmin' ? 'global' : null);
export function canOpenChat(actor: DeskActor, ticket: ChatAttendance | null): boolean {
  const id = chatActorId(actor);
  if (!id) return false;
  if (!ticket || ticket.status === 'closed' || actor.role === 'admin' || actor.role === 'superadmin') return true;
  return (
    (!ticket.assigneeId || ticket.assigneeId === actor.userId) && (!ticket.chatOpenedBy || ticket.chatOpenedBy === id)
  );
}
export function hasOpenedChat(actor: DeskActor, ticket: ChatAttendance | null): boolean {
  const id = chatActorId(actor);
  return Boolean(
    id &&
      ticket?.status === 'active' &&
      ticket.chatOpenedAt &&
      ticket.chatOpenedBy === id &&
      (ticket.assigneeId || null) === (actor.userId || null),
  );
}

// Historical opening survives a transfer, queue reset or closing the current cycle.
// Closed tickets and legacy tickets with a recorded response also count as prior attendance.
export function hasConversationOpenedBefore(
  ticket: {
    status: string;
    chatOpenedAt?: Date | null;
    firstResponseAt?: Date | null;
    events?: unknown[];
  } | null,
): boolean {
  return Boolean(
    ticket && (ticket.status === 'closed' || ticket.chatOpenedAt || ticket.firstResponseAt || ticket.events?.length),
  );
}

// Incoming chat content reopens only a closed attendance, never a delivery update,
// history item sent before closure, group event, or a message from the operator.
export function inboundDeskTarget(
  input: {
    remoteJid: unknown;
    remoteJidAlt?: unknown;
    fromMe: unknown;
    id: unknown;
    messageType: unknown;
    timestamp: unknown;
  },
  now = Date.now(),
) {
  if (
    input.fromMe !== false ||
    typeof input.id !== 'string' ||
    !input.id.trim() ||
    input.id.length > 256 ||
    typeof input.messageType !== 'string' ||
    [
      'protocolMessage',
      'reactionMessage',
      'reaction',
      'system',
      'secretEncryptedMessage',
      'messageContextInfo',
      'unknown',
    ].includes(input.messageType)
  )
    return null;
  const jid = normalizeDeskJid(input.remoteJid);
  if (!jid) return null;
  const seconds = Number(input.timestamp);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const millis = seconds >= 1e12 ? seconds : seconds * 1000;
  if (millis > now + 120000) return null;
  const alt = normalizeDeskJid(input.remoteJidAlt);
  return {
    jids: [...new Set([jid, ...(alt ? [alt] : [])])],
    messageId: input.id,
    // Provider timestamps may have only second precision; include the same second.
    closedBefore: new Date(Math.min(now, Math.floor(millis / 1000) * 1000 + 999)),
  };
}
