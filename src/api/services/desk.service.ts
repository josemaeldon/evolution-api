import { prismaRepository, sendMessageController } from '@api/server.module';
import { getManagerPrincipal, globalManagerKey } from '@api/services/manager-saas.service';
import { RequestHandler } from 'express';

import { chooseDeskAgent, hasOpenedChat, inboundDeskTarget, normalizeDeskJid } from './desk.logic';

export async function assignWaitingDeskTicket(ticketId: string) {
  const ticket = await prismaRepository.deskTicket.findUnique({ where: { id: ticketId }, include: { instance: true } });
  if (
    !ticket ||
    ticket.status !== 'waiting' ||
    ticket.awaitingReopen ||
    ticket.assigneeId ||
    !ticket.departmentId ||
    !ticket.instance.companyId
  )
    return false;
  const dept = await prismaRepository.deskDepartment.findFirst({
    where: { id: ticket.departmentId, instanceId: ticket.instanceId, autoAssign: true },
  });
  if (!dept || !dept.members.length) return false;
  const users = await prismaRepository.managerUser.findMany({
    where: {
      id: { in: dept.members },
      active: true,
      companyId: ticket.instance.companyId,
      deskAgent: { is: { availability: 'available' } },
    },
    select: { id: true },
  });
  const counts = await prismaRepository.deskTicket.groupBy({
    by: ['assigneeId'],
    where: { instanceId: ticket.instanceId, status: 'active', assigneeId: { in: users.map((u) => u.id) } },
    _count: { _all: true },
  });
  const selected = chooseDeskAgent(
    users.map((u) => ({ id: u.id, load: counts.find((c) => c.assigneeId === u.id)?._count._all || 0 })),
  );
  if (!selected) return false;
  return prismaRepository.$transaction(async (tx) => {
    const result = await tx.deskTicket.updateMany({
      where: { id: ticket.id, version: ticket.version, status: 'waiting', assigneeId: null, awaitingReopen: false },
      data: {
        assigneeId: selected,
        assignedAt: new Date(),
        status: 'active',
        chatOpenedBy: null,
        chatOpenedAt: null,
        version: { increment: 1 },
      },
    });
    if (!result.count) return false;
    await tx.deskEvent.create({
      data: { ticketId: ticket.id, kind: 'auto_assigned', detail: { assigneeId: selected } },
    });
    return true;
  });
}

// External API credentials and non-attendance group conversations are intentionally unaffected.
export const enforceDeskAssignment: RequestHandler = async (req, res, next) => {
  const principal: import('@api/services/manager-saas.service').ManagerPrincipal | undefined =
    getManagerPrincipal(req) ||
    (req.get('x-cloudbr-chat') === '1' && globalManagerKey(req) ? { role: 'superadmin' as const } : undefined);
  if (!principal) return next();
  const rawJids = Array.isArray(req.body?.remoteJids)
    ? req.body.remoteJids
    : [req.body?.number || req.body?.remoteJid || req.body?.key?.remoteJid];
  const jids = rawJids
    .map((value: unknown) => normalizeDeskJid(value))
    .filter((jid: string | null): jid is string => !!jid);
  if (!jids.length) return next();
  try {
    const tickets = await prismaRepository.deskTicket.findMany({
      where: {
        remoteJid: { in: jids },
        instance: {
          name: req.params.instanceName,
          ...('companyId' in principal && principal.companyId ? { companyId: principal.companyId } : {}),
        },
      },
      select: { remoteJid: true, assigneeId: true, status: true, chatOpenedBy: true, chatOpenedAt: true },
    });
    if (
      jids.some((jid: string) => !hasOpenedChat(principal, tickets.find((ticket) => ticket.remoteJid === jid) || null))
    ) {
      return res.status(409).json({ error: 'Clique em Abrir conversa antes de iniciar o atendimento.' });
    }
    return next();
  } catch (error) {
    return next(error);
  }
};

export async function recordDeskResponse(instanceId: string, jid: string, actorId: string) {
  await prismaRepository.deskTicket.updateMany({
    where: { instanceId, remoteJid: jid, assigneeId: actorId, status: 'active', firstResponseAt: null },
    data: { firstResponseAt: new Date() },
  });
}

// Claim before sending. An uncertain send never goes back into the automatic queue.
let deskQueueRunning = false;
export async function processDeskQueue() {
  if (deskQueueRunning) return;
  deskQueueRunning = true;
  try {
    await processDeskQueueOnce();
  } finally {
    deskQueueRunning = false;
  }
}
async function processDeskQueueOnce() {
  const departments = await prismaRepository.deskDepartment.findMany({
    where: { autoAssign: true },
    select: { id: true, instanceId: true },
  });
  for (const department of departments) {
    const waiting = await prismaRepository.deskTicket.findMany({
      where: {
        instanceId: department.instanceId,
        status: 'waiting',
        departmentId: department.id,
        awaitingReopen: false,
      },
      orderBy: { openedAt: 'asc' },
      take: 10,
      select: { id: true },
    });
    for (const item of waiting) {
      if (!(await assignWaitingDeskTicket(item.id))) break;
    }
  }
  await prismaRepository.deskTask.updateMany({
    where: { status: 'sending', updatedAt: { lt: new Date(Date.now() - 10 * 60_000) } },
    data: { status: 'review', error: 'Envio interrompido; verifique a entrega' },
  });
  const job = await prismaRepository.deskTask.findFirst({
    where: { kind: 'message', status: 'pending', dueAt: { lte: new Date() } },
    include: { instance: { include: { Company: true } } },
    orderBy: { dueAt: 'asc' },
  });
  if (!job) return;
  const claimed = await prismaRepository.deskTask.updateMany({
    where: { id: job.id, status: 'pending' },
    data: { status: 'sending' },
  });
  if (!claimed.count) return;
  try {
    if (job.creatorId) {
      if (!job.instance.companyId) throw new Error('Instância sem empresa');
      const creator = await prismaRepository.managerUser.findFirst({
        where: { id: job.creatorId, companyId: job.instance.companyId, active: true, company: { active: true } },
        select: { id: true },
      });
      if (!creator) throw new Error('Criador sem autorização atual');
      const ticket = await prismaRepository.deskTicket.findUnique({
        where: { instanceId_remoteJid: { instanceId: job.instanceId, remoteJid: job.remoteJid } },
      });
      if (ticket && ticket.status !== 'closed' && ticket.assigneeId !== creator.id)
        throw new Error('Atendimento transferido ou aguardando atribuição');
    } else if (job.instance.Company && !job.instance.Company.active) {
      throw new Error('Empresa inativa');
    }
    await sendMessageController.sendText(
      { instanceName: job.instance.name },
      { number: job.remoteJid, text: job.body },
    );
    await prismaRepository.deskTask.update({ where: { id: job.id }, data: { status: 'sent' } });
  } catch (error) {
    await prismaRepository.deskTask.update({
      where: { id: job.id },
      data: { status: 'review', error: String(error).slice(0, 500) },
    });
  }
}

// Automated handoff never takes ownership away from an existing human agent.
export async function handoffDeskTicket(instanceId: string, jid: string, departmentId?: string) {
  const remoteJid = normalizeDeskJid(jid);
  if (!remoteJid) throw new Error('Contato inválido');
  if (departmentId && !(await prismaRepository.deskDepartment.findFirst({ where: { id: departmentId, instanceId } })))
    throw new Error('Departamento inválido');
  const ticketId = await prismaRepository.$transaction(async (tx) => {
    const ticket = await tx.deskTicket.upsert({
      where: { instanceId_remoteJid: { instanceId, remoteJid } },
      create: { instanceId, remoteJid, departmentId },
      update: {},
    });
    if (ticket.status === 'closed') {
      const reopened = await tx.deskTicket.updateMany({
        where: { id: ticket.id, version: ticket.version, status: 'closed' },
        data: {
          status: 'waiting',
          stage: 'new',
          awaitingReopen: false,
          departmentId: departmentId || null,
          assigneeId: null,
          assignedAt: null,
          firstResponseAt: null,
          closedAt: null,
          chatOpenedBy: null,
          chatOpenedAt: null,
          satisfaction: null,
          archived: false,
          openedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (!reopened.count) return ticket.id;
    } else if (ticket.status === 'waiting' && !ticket.assigneeId && departmentId && !ticket.departmentId) {
      await tx.deskTicket.updateMany({
        where: { id: ticket.id, version: ticket.version, status: 'waiting', assigneeId: null },
        data: { departmentId, version: { increment: 1 } },
      });
    }
    await tx.deskEvent.create({ data: { ticketId: ticket.id, kind: 'automation_handoff' } });
    return ticket.id;
  });
  await assignWaitingDeskTicket(ticketId);
}

// Release closed conversations on genuine incoming messages without assigning them.
// Department membership, pinned/muted settings and previous audit events remain intact.
export async function reopenDeskOnInbound(instanceId: string, input: Parameters<typeof inboundDeskTarget>[0]) {
  const now = new Date();
  const target = inboundDeskTarget(input, now.getTime());
  if (!target) return;
  const tickets = await prismaRepository.deskTicket.findMany({
    where: { instanceId, remoteJid: { in: target.jids }, status: 'closed', closedAt: { lte: target.closedBefore } },
    select: {
      id: true,
      version: true,
      remoteJid: true,
      closedAt: true,
      assigneeId: true,
      firstResponseAt: true,
      openedAt: true,
      satisfaction: true,
    },
  });
  if (!tickets.length) return;
  // Providers may redeliver existing messages; do not reopen a second attendance.
  const alreadyStored = await prismaRepository.message.findFirst({
    where: {
      instanceId,
      AND: [
        { key: { path: ['id'], equals: target.messageId } },
        {
          OR: target.jids.flatMap((jid) => [
            { key: { path: ['remoteJid'], equals: jid } },
            { key: { path: ['remoteJidAlt'], equals: jid } },
          ]),
        },
      ],
    },
    select: { id: true },
  });
  if (alreadyStored) return;
  for (const ticket of tickets) {
    await prismaRepository.$transaction(async (tx) => {
      const seen = await tx.deskEvent.findFirst({
        where: {
          ticketId: ticket.id,
          kind: 'incoming_reopened',
          detail: { path: ['messageId'], equals: target.messageId },
        },
        select: { id: true },
      });
      if (seen) return;
      const changed = await tx.deskTicket.updateMany({
        where: {
          id: ticket.id,
          instanceId,
          version: ticket.version,
          status: 'closed',
          closedAt: { lte: target.closedBefore },
        },
        data: {
          status: 'waiting',
          stage: 'new',
          awaitingReopen: true,
          assigneeId: null,
          assignedAt: null,
          chatOpenedBy: null,
          chatOpenedAt: null,
          firstResponseAt: null,
          closedAt: null,
          satisfaction: null,
          archived: false,
          openedAt: now,
          version: { increment: 1 },
        },
      });
      if (!changed.count) return;
      await tx.deskEvent.create({
        data: {
          ticketId: ticket.id,
          kind: 'incoming_reopened',
          detail: {
            messageId: target.messageId,
            previousAssigneeId: ticket.assigneeId,
            previousOpenedAt: ticket.openedAt.toISOString(),
            previousClosedAt: ticket.closedAt?.toISOString() || null,
            previousFirstResponseAt: ticket.firstResponseAt?.toISOString() || null,
            previousSatisfaction: ticket.satisfaction,
          },
        },
      });
    });
  }
}
