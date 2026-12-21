import { createHash } from 'node:crypto';

export function conversationActor(userId?: string, apiKey?: string): string | null {
  if (userId) return 'user:' + userId;
  return apiKey ? 'key:' + createHash('sha256').update(apiKey).digest('hex') : null;
}

export type NoteAccess = { actor: string; canManageAll: boolean; companyId?: string };

export function noteAccess(userId?: string, role?: string, companyId?: string, globalKey?: string): NoteAccess | null {
  if (userId && companyId && (role === 'user' || role === 'admin')) {
    return { actor: conversationActor(userId)!, canManageAll: role === 'admin', companyId };
  }
  if (globalKey) return { actor: conversationActor(undefined, globalKey)!, canManageAll: true };
  return null;
}

function noteScope(access: NoteAccess) {
  return {
    kind: 'note',
    ...(access.companyId ? { noteCompanyId: access.companyId } : {}),
    ...(!access.canManageAll ? { ownerKey: access.actor } : {}),
  };
}

export function conversationWhere(instanceId: string, jid: string, actor: string, access?: NoteAccess) {
  return {
    instanceId,
    AND: [
      { OR: [{ remoteJid: jid }, { aliases: { has: jid } }] },
      { OR: [{ kind: 'call' }, noteScope(access || { actor, canManageAll: false })] },
    ],
  };
}

export function privateNoteWhere(instanceId: string, jid: string, id: string, access: NoteAccess) {
  return { instanceId, remoteJid: jid, id, ...noteScope(access) };
}

export function normalizeNote(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const body = value.trim();
  return body.length > 0 && body.length <= 10000 ? body : null;
}
