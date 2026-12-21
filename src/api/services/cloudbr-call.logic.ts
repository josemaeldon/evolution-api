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
