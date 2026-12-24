import { createHash } from 'node:crypto';

import { authGuard } from '@api/guards/auth.guard';
import { prismaRepository } from '@api/server.module';
import {
  disabledVoip,
  isDirectCallJid,
  permitsVoip,
  resolveVoipPolicy,
  type VoipPolicy,
} from '@api/services/cloudbr-call.logic';
import {
  acceptCloudbrCall,
  cloudbrCallJids,
  cloudbrCallStatus,
  endCloudbrCall,
  placeCloudbrCall,
  updateCloudbrCallPolicy,
} from '@api/services/cloudbr-call.service';
import { instanceVoipPolicy, voipInstanceSelect } from '@api/services/company-voip.service';
import { chatActorId, hasOpenedChat } from '@api/services/desk.logic';
import { getManagerPrincipal, globalManagerKey } from '@api/services/manager-saas.service';
import { Request, Router } from 'express';

export const cloudbrCallRouter = Router();
cloudbrCallRouter.use('/:instanceName', authGuard.apikey);
function actor(req: Request) {
  return (
    getManagerPrincipal(req)?.userId ||
    createHash('sha256')
      .update(req.get('apikey') || '')
      .digest('hex')
  );
}
async function access(req: Request, jids: string[], instanceName: string, allowWaiting: boolean, claim = false) {
  const principal: import('@api/services/manager-saas.service').ManagerPrincipal | undefined =
    getManagerPrincipal(req) ||
    (req.get('x-cloudbr-chat') === '1' && globalManagerKey(req) ? { role: 'superadmin' as const } : undefined);
  if (!principal) return true;
  const instance = await prismaRepository.instance.findFirst({
    where: {
      name: instanceName,
      ...('companyId' in principal && principal.companyId ? { companyId: principal.companyId } : {}),
    },
    select: { id: true },
  });
  if (!instance) return false;
  const tickets = await prismaRepository.deskTicket.findMany({
    where: { remoteJid: { in: jids }, instanceId: instance.id },
  });
  if (!allowWaiting)
    return (
      tickets.some((ticket) => hasOpenedChat(principal, ticket)) &&
      tickets.every(
        (ticket) =>
          ticket.status === 'closed' ||
          ((!ticket.assigneeId || ticket.assigneeId === principal.userId) &&
            (!ticket.chatOpenedBy || ticket.chatOpenedBy === chatActorId(principal))),
      )
    );
  const operatorId = principal.userId;
  const owner = chatActorId(principal);
  for (const ticket of tickets) {
    if (
      ticket.status !== 'closed' &&
      ((ticket.assigneeId && ticket.assigneeId !== operatorId) ||
        (ticket.chatOpenedBy && ticket.chatOpenedBy !== owner))
    )
      return false;
    if (
      ticket.departmentId &&
      operatorId &&
      ticket.assigneeId !== operatorId &&
      !(await prismaRepository.deskDepartment.findFirst({
        where: { id: ticket.departmentId, instanceId: ticket.instanceId, members: { has: operatorId } },
        select: { id: true },
      }))
    )
      return false;
  }
  if (claim)
    await prismaRepository.$transaction(async (tx) => {
      const now = new Date();
      const targets = tickets.length ? tickets : [null];
      for (const ticket of targets) {
        if (ticket && hasOpenedChat(principal, ticket)) continue;
        const data = {
          status: 'active',
          assigneeId: operatorId || null,
          assignedAt: now,
          awaitingReopen: false,
          chatOpenedBy: owner,
          chatOpenedAt: now,
          ...(ticket?.status === 'closed'
            ? { openedAt: now, firstResponseAt: null, closedAt: null, satisfaction: null, stage: 'new' }
            : {}),
        };
        if (!ticket) {
          await tx.deskTicket.create({
            data: {
              instanceId: instance.id,
              remoteJid: jids[0],
              ...data,
              events: { create: { kind: 'chat_opened', actorId: operatorId, detail: { via: 'incoming_call' } } },
            },
          });
          continue;
        }
        const result = await tx.deskTicket.updateMany({
          where: { id: ticket.id, version: ticket.version },
          data: { ...data, version: { increment: 1 } },
        });
        if (result.count !== 1) throw new Error('Atendimento assumido por outro usuário');
        await tx.deskEvent.create({
          data: { ticketId: ticket.id, actorId: operatorId, kind: 'chat_opened', detail: { via: 'incoming_call' } },
        });
      }
    });
  return true;
}
const permitted = (req: Request, jid: string) => access(req, [jid], req.params.instanceName, false);
async function canUseVoip(req: Request) {
  const principal = getManagerPrincipal(req);
  if (!principal) return true; // authenticated integration/global API credential
  if (!principal.userId || !principal.companyId) return false;
  return !!(await prismaRepository.managerUser.findFirst({
    where: { id: principal.userId, companyId: principal.companyId, active: true, voipAllowed: true },
    select: { id: true },
  }));
}
async function statusFor(req: Request, instanceName: string, policy: VoipPolicy, allowedUser: boolean) {
  updateCloudbrCallPolicy(instanceName, policy);
  const effective = allowedUser ? policy : disabledVoip;
  const status = cloudbrCallStatus(instanceName, actor(req));
  const allowed = await Promise.all(
    status.calls
      .filter((c) => permitsVoip(effective, c.direction, c.video))
      .map(async (c) =>
        (await access(req, cloudbrCallJids(instanceName, c.id), instanceName, c.state === 'incoming')) ? c : null,
      ),
  );
  return { ...status, ...effective, ready: effective.enabled && status.ready, calls: allowed.filter(Boolean) };
}
cloudbrCallRouter.get('/', authGuard.apikey, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const names = (process.env.CLOUDBR_VOIP_INSTANCES || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const principal = getManagerPrincipal(req);
  const globalKey = globalManagerKey(req);
  if (principal && !principal.companyId) return res.json({ instances: [] });
  if (!principal && !globalKey && !req.get('apikey')) return res.sendStatus(401);
  const scope = principal ? { companyId: principal.companyId } : globalKey ? {} : { token: req.get('apikey') };
  if (!(await canUseVoip(req))) return res.json({ instances: [] });
  const instances = await prismaRepository.instance.findMany({
    where: {
      ...scope,
      integration: 'WHATSAPP-BAILEYS',
      OR: [
        { voipEnabled: true, Company: { is: { voipEnabled: true, active: true } } },
        { name: { in: names }, OR: [{ companyId: null }, { Company: { is: { voipEnabled: null, active: true } } }] },
      ],
    },
    select: voipInstanceSelect,
  });
  const policies = instances
    .map((i) => ({ name: i.name, policy: resolveVoipPolicy(i, process.env.CLOUDBR_VOIP_INSTANCES) }))
    .filter((i) => i.policy.enabled);
  return res.json({
    instances: await Promise.all(
      policies.map(async (i) => ({
        instanceName: i.name,
        ...(await statusFor(req, i.name, i.policy, true).catch(() => ({ ...i.policy, ready: false, calls: [] }))),
      })),
    ),
  });
});
cloudbrCallRouter.get('/:instanceName', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(
    await statusFor(
      req,
      req.params.instanceName,
      await instanceVoipPolicy(req.params.instanceName),
      await canUseVoip(req),
    ),
  );
});
cloudbrCallRouter.post('/:instanceName/start', async (req, res) => {
  const { remoteJid, video } = req.body || {};
  if (!isDirectCallJid(remoteJid) || typeof video !== 'boolean')
    return res.status(400).json({ error: 'Contato ou formato inválido' });
  const policy = await instanceVoipPolicy(req.params.instanceName);
  updateCloudbrCallPolicy(req.params.instanceName, policy);
  if (!(await canUseVoip(req)) || !permitsVoip(policy, 'outgoing', video))
    return res.status(403).json({ error: 'Telefonia não permitida' });
  if (!(await permitted(req, remoteJid))) return res.status(403).json({ error: 'Assuma a conversa antes de ligar' });
  try {
    return res.json(await placeCloudbrCall(req.params.instanceName, actor(req), remoteJid, video));
  } catch {
    return res
      .status(409)
      .json({ error: 'Não foi possível iniciar a chamada. Verifique a conexão e se já existe ligação ativa.' });
  }
});
cloudbrCallRouter.post('/:instanceName/:id/accept', async (req, res) => {
  const policy = await instanceVoipPolicy(req.params.instanceName);
  updateCloudbrCallPolicy(req.params.instanceName, policy);
  const call = cloudbrCallStatus(req.params.instanceName, actor(req)).calls.find((c) => c.id === req.params.id);
  if (!(await canUseVoip(req)) || !call || !permitsVoip(policy, 'incoming', call.video))
    return res.status(403).json({ error: 'Telefonia não permitida' });
  const jids = cloudbrCallJids(req.params.instanceName, req.params.id);
  if (!jids.length || !(await access(req, jids, req.params.instanceName, true)))
    return res.status(403).json({ error: 'Chamada indisponível para este atendente' });
  try {
    return res.json(
      await acceptCloudbrCall(req.params.instanceName, actor(req), req.params.id, async () => {
        if (!(await access(req, jids, req.params.instanceName, true, true)))
          throw new Error('Atendimento indisponível');
      }),
    );
  } catch {
    return res.status(409).json({ error: 'Não foi possível atender a ligação' });
  }
});
cloudbrCallRouter.post('/:instanceName/:id/end', async (req, res) => {
  // Retained terminal calls still undergo the same instance and assignment checks.
  // A repeated hangup from the same authorized actor is a successful no-op.
  if (!(await canUseVoip(req))) return res.status(403).json({ error: 'Telefonia não permitida' });
  const jids = cloudbrCallJids(req.params.instanceName, req.params.id, true);
  if (
    !jids.length ||
    !(await access(req, jids, req.params.instanceName, true)) ||
    !endCloudbrCall(req.params.instanceName, actor(req), req.params.id)
  )
    return res.status(409).json({ error: 'Chamada indisponível' });
  return res.sendStatus(204);
});
