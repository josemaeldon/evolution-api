// A mention is a notification, not the referenced status itself.
export type StatusReference = { id: string; fromMe: boolean; participant?: string };
export type StatusMention = { reference: StatusReference | null };

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;

const wrappers = [
  "associatedChildMessage", "ephemeralMessage", "viewOnceMessage", "viewOnceMessageV2",
  "viewOnceMessageV2Extension", "documentWithCaptionMessage", "deviceSentMessage",
  "editedMessage", "groupStatusMessage", "groupStatusMessageV2",
];

export function getStatusMention(value: unknown, messageType?: string): StatusMention | null {
  if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return messageType === "statusMentionMessage" ? { reference: null } : null; }
  }
  let content = record(value);
  for (let depth = 0; content && depth <= 10; depth++) {
    if (Object.prototype.hasOwnProperty.call(content, "statusMentionMessage")) {
      const mention = record(content.statusMentionMessage);
      const protocol = record(record(mention?.message)?.protocolMessage);
      const key = record(protocol?.key);
      if (!key || key.remoteJid !== "status@broadcast" || typeof key.id !== "string" ||
          !key.id.trim() || key.id.length > 128 || typeof key.fromMe !== "boolean") return { reference: null };
      return { reference: { id: key.id, fromMe: key.fromMe,
        ...(typeof key.participant === "string" && key.participant ? { participant: key.participant } : {}) } };
    }
    content = wrappers.map(wrapper => record(record(content?.[wrapper])?.message)).find(Boolean) || null;
  }
  return messageType === "statusMentionMessage" ? { reference: null } : null;
}

export function statusMentionLabel(fromMe: boolean): string {
  return fromMe ? "Você mencionou este contato em um status." : "Você foi mencionado em um status.";
}

const normalizeJid = (jid: string) => jid.replace(/:\d+(?=@)/, "");

// Only return the exact, unexpired status from the existing authorized history endpoint.
export function findMentionedStatus<T extends { key?: unknown; messageTimestamp?: unknown }>(statuses: T[], reference: StatusReference, now = Date.now()): T | undefined {
  if (!Array.isArray(statuses)) return undefined;
  const matches = statuses.filter(status => {
    const key = record(status?.key);
    const stamp = status?.messageTimestamp;
    if (typeof stamp !== "number" && typeof stamp !== "string") return false;
    const numeric = Number(stamp);
    const timestamp = Number.isFinite(numeric) ? numeric < 1e12 ? numeric * 1000 : numeric : Date.parse(String(stamp));
    if (!Number.isFinite(timestamp) || timestamp > now || timestamp <= now - 86400000) return false;
    if (!key || key.remoteJid !== "status@broadcast" || key.id !== reference.id || key.fromMe !== reference.fromMe) return false;
    if (!reference.participant || (reference.participant === "status_me" && reference.fromMe)) return true;
    return [key.participant, key.participantAlt].some(value => typeof value === "string" &&
      normalizeJid(value) === normalizeJid(reference.participant!));
  });
  return matches.length === 1 ? matches[0] : undefined;
}
