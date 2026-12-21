export const CALL_WIDTH = 320;
export const CALL_HEIGHT = 240;
export const CALL_FPS = 10;
export const AUDIO_BYTES = 1920;
export const VIDEO_BYTES = CALL_WIDTH * CALL_HEIGHT * 3 / 2;

export function isDirectCallJid(jid: unknown): jid is string {
  return typeof jid === 'string' && /^\d{8,20}@(s\.whatsapp\.net|lid)$/.test(jid);
}
export function callsEnabled(instance: string, allowlist: string | undefined): boolean {
  return !!allowlist && allowlist.split(',').map(x => x.trim()).includes(instance);
}
export function validMedia(kind: string, byteLength: number, video: boolean): boolean {
  return kind === 'audio' ? byteLength === AUDIO_BYTES : kind === 'video' && video && byteLength === VIDEO_BYTES;
}
export function canAccessCall(owner: string | null, actor: string) {
  return owner === null || owner === actor;
}

// Incoming signaling may carry a device-qualified JID or a phone-number alias.
export function incomingCallJids(offer: { callerPn?: unknown; caller?: unknown; from?: unknown; isGroup?: boolean }): string[] {
  if (offer.isGroup) return [];
  const normalize = (value: unknown, phone = false) => {
    if (typeof value !== 'string') return null;
    const jid = phone && /^\d{8,20}$/.test(value) ? value + '@s.whatsapp.net' : value;
    const match = /^(\d{8,20})(?::\d+)?@(s\.whatsapp\.net|c\.us|hosted|lid|hosted\.lid)$/.exec(jid);
    if (!match) return null;
    return match[1] + '@' + (match[2].endsWith('lid') ? 'lid' : 's.whatsapp.net');
  };
  return [...new Set([normalize(offer.callerPn, true), normalize(offer.caller), normalize(offer.from)].filter((jid): jid is string => !!jid))];
}
