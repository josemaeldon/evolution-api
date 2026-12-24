import { prismaRepository } from '@api/server.module';

import type { CallHistorySnapshot } from './cloudbr-call.service';

export async function writeCallHistory(snapshot: CallHistorySnapshot) {
  const instance = await prismaRepository.instance.findUnique({
    where: { name: snapshot.instanceName },
    select: { id: true },
  });
  if (!instance) return;
  const data = {
    remoteJid: snapshot.jid,
    aliases: snapshot.aliases,
    direction: snapshot.direction,
    video: snapshot.video,
    callStatus: snapshot.status,
    acceptedAt: snapshot.acceptedAt ? new Date(snapshot.acceptedAt) : null,
    activeAt: snapshot.activeAt ? new Date(snapshot.activeAt) : null,
    endedAt: snapshot.endedAt ? new Date(snapshot.endedAt) : null,
  };
  await prismaRepository.managerConversationEntry.upsert({
    where: { instanceId_callId: { instanceId: instance.id, callId: snapshot.id } },
    create: {
      ...data,
      instanceId: instance.id,
      kind: 'call',
      callId: snapshot.id,
      createdAt: new Date(snapshot.createdAt),
    },
    update: data,
  });
}
