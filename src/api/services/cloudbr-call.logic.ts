export const CALL_WIDTH = 320;
export const CALL_HEIGHT = 240;
export const CALL_FPS = 10;
export const AUDIO_BYTES = 1920;
export const VIDEO_BYTES = (CALL_WIDTH * CALL_HEIGHT * 3) / 2;

export function isDirectCallJid(jid: unknown): jid is string {
  return typeof jid === 'string' && /^\d{8,20}@(s\.whatsapp\.net|lid)$/.test(jid);
}
export function callsEnabled(instance: string, allowlist: string | undefined): boolean {
  return (
    !!allowlist &&
    allowlist
      .split(',')
      .map((x) => x.trim())
      .includes(instance)
  );
}
export function validMedia(kind: string, byteLength: number, video: boolean): boolean {
  return kind === 'audio' ? byteLength === AUDIO_BYTES : kind === 'video' && video && byteLength === VIDEO_BYTES;
}
export function canAccessCall(owner: string | null, actor: string) {
  return owner === null || owner === actor;
}

// Incoming signaling may carry a device-qualified JID or a phone-number alias.
export function incomingCallJids(offer: {
  callerPn?: unknown;
  caller?: unknown;
  from?: unknown;
  isGroup?: boolean;
}): string[] {
  if (offer.isGroup) return [];
  const normalize = (value: unknown, phone = false) => {
    if (typeof value !== 'string') return null;
    const jid = phone && /^\d{8,20}$/.test(value) ? value + '@s.whatsapp.net' : value;
    const match = /^(\d{1,20})(?::\d+)?@(s\.whatsapp\.net|c\.us|hosted|lid|hosted\.lid)$/.exec(jid);
    if (!match || (!match[2].endsWith('lid') && match[1].length < 8)) return null;
    return match[1] + '@' + (match[2].endsWith('lid') ? 'lid' : 's.whatsapp.net');
  };
  return [
    ...new Set(
      [normalize(offer.callerPn, true), normalize(offer.caller), normalize(offer.from)].filter(
        (jid): jid is string => !!jid,
      ),
    ),
  ];
}

// Read only signaling metadata. Never store raw encrypted call nodes or media.
export type IncomingSignal = {
  id: string;
  caller?: string;
  callerPn?: string;
  from?: string;
  isVideo?: boolean;
  isGroup?: boolean;
};
type SignalNode = { tag?: string; attrs?: Record<string, string>; content?: unknown };
export function rawCallSignal(
  node: SignalNode,
): { kind: 'offer' | 'end'; offer: IncomingSignal; endStatus?: string } | null {
  if (node?.tag !== 'call' || node.attrs?.offline || !Array.isArray(node.content)) return null;
  const child = (node.content as SignalNode[]).find((n) =>
    ['offer', 'terminate', 'reject', 'accept', 'timeout'].includes(n?.tag || ''),
  );
  const attrs = child?.attrs;
  if (!child || !attrs?.['call-id'] || attrs['call-id'].length > 128) return null;
  const offer = {
    id: attrs['call-id'],
    caller: attrs['call-creator'] || attrs.from || node.attrs?.from,
    callerPn: attrs.caller_pn,
    from: node.attrs?.from || attrs.from,
    isGroup: attrs.type === 'group' || !!attrs['group-jid'] || !!node.attrs?.from?.endsWith('@g.us'),
    isVideo: Array.isArray(child.content) && child.content.some((n) => n?.tag === 'video'),
  };
  if (child.tag !== 'offer') return { kind: 'end', offer, endStatus: child.tag };
  return incomingCallJids(offer).length ? { kind: 'offer', offer } : null;
}

export type VoipPolicy = { enabled: boolean; voice: boolean; video: boolean; incoming: boolean; outgoing: boolean };
export const disabledVoip: VoipPolicy = {
  enabled: false,
  voice: false,
  video: false,
  incoming: false,
  outgoing: false,
};
export const unrestrictedVoip: VoipPolicy = { enabled: true, voice: true, video: true, incoming: true, outgoing: true };
type CompanyVoip = {
  active: boolean;
  voipEnabled: boolean | null;
  voipVoice: boolean;
  voipVideo: boolean;
  voipIncoming: boolean;
  voipOutgoing: boolean;
};
export function resolveVoipPolicy(
  instance: { name: string; integration: string | null; voipEnabled: boolean | null; Company?: CompanyVoip | null },
  legacy?: string,
): VoipPolicy {
  if (instance.integration !== 'WHATSAPP-BAILEYS' || instance.Company?.active === false) return disabledVoip;
  const company = instance.Company;
  if (company && company.voipEnabled !== null) {
    if (!company.voipEnabled || instance.voipEnabled !== true) return disabledVoip;
    return {
      enabled: true,
      voice: company.voipVoice,
      video: company.voipVideo,
      incoming: company.voipIncoming,
      outgoing: company.voipOutgoing,
    };
  }
  // Legacy instances retain the exact allow-list until explicitly managed.
  return instance.voipEnabled === false || !callsEnabled(instance.name, legacy) ? disabledVoip : unrestrictedVoip;
}
export function permitsVoip(policy: VoipPolicy, direction: 'incoming' | 'outgoing', video: boolean): boolean {
  return policy.enabled && policy[direction] && (video ? policy.video : policy.voice);
}
export function validVoipSettings(value: any): boolean {
  return (
    !!value &&
    ['voipEnabled', 'voipVoice', 'voipVideo', 'voipIncoming', 'voipOutgoing'].every(
      (k) => typeof value[k] === 'boolean',
    ) &&
    Number.isSafeInteger(value.maxVoipInstances) &&
    value.maxVoipInstances >= 0 &&
    value.maxVoipInstances <= 100000
  );
}
