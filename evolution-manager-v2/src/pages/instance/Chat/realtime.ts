export const normalizeRealtimeJid = (jid?: string | null) =>
  jid?.replace(/:\d+(?=@)/g, "").trim().toLowerCase().replace(/@c\.us$/, "@s.whatsapp.net");

export function matchesRealtimeChat(key: { remoteJid?: string; remoteJidAlt?: string } | undefined, jid?: string) {
  const target = normalizeRealtimeJid(jid);
  return !!target && [key?.remoteJid, key?.remoteJidAlt].some(value => normalizeRealtimeJid(value) === target);
}

export function realtimeItems<T>(event: { instance?: string; data?: T | T[] } | undefined, instance?: string): T[] {
  if (!instance || !event || event.instance !== instance || !event.data) return [];
  return Array.isArray(event.data) ? event.data : [event.data];
}
