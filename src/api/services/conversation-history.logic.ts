import { createHash } from 'node:crypto';

export function conversationActor(userId?: string, apiKey?: string): string | null {
  if (userId) return 'user:' + userId;
  return apiKey ? 'key:' + createHash('sha256').update(apiKey).digest('hex') : null;
}

export function conversationWhere(instanceId: string, jid: string, actor: string) {
  return {
    instanceId,
    AND: [
      { OR: [{ remoteJid: jid }, { aliases: { has: jid } }] },
      { OR: [{ kind: 'call' }, { kind: 'note', ownerKey: actor }] },
    ],
  };
}

export function normalizeNote(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const body = value.trim();
  return body.length > 0 && body.length <= 10000 ? body : null;
}
