import { prismaRepository, waMonitor } from '@api/server.module';

import { disabledVoip, resolveVoipPolicy, type VoipPolicy } from './cloudbr-call.logic';
import { loadCallRuntime, updateCloudbrCallPolicy } from './cloudbr-call.service';

export const voipInstanceSelect = {
  id: true,
  name: true,
  integration: true,
  voipEnabled: true,
  Company: {
    select: {
      active: true,
      voipEnabled: true,
      voipVoice: true,
      voipVideo: true,
      voipIncoming: true,
      voipOutgoing: true,
    },
  },
} as const;

export async function instanceVoipPolicy(name: string): Promise<VoipPolicy> {
  const instance = await prismaRepository.instance.findUnique({ where: { name }, select: voipInstanceSelect });
  return instance ? resolveVoipPolicy(instance, process.env.CLOUDBR_VOIP_INSTANCES) : disabledVoip;
}

export async function applyInstanceVoip(name: string) {
  const policy = await instanceVoipPolicy(name);
  updateCloudbrCallPolicy(name, policy);
  // The channel owns the socket lifecycle; never logout or delete auth data.
  const channel = waMonitor.waInstances[name] as unknown as
    | { requestCloudbrVoipReconnect?: (enabled: boolean) => boolean }
    | undefined;
  if (!channel?.requestCloudbrVoipReconnect) return false;
  // Verify the optional runtime before disrupting a connected legacy socket.
  if (policy.enabled) await loadCallRuntime(name, true);
  return channel.requestCloudbrVoipReconnect(policy.enabled);
}
