import { prismaRepository } from '@api/server.module';
import {
  canClaimTicket,
  canManageTicket,
  canOpenChat,
  canSetConversationStatus,
  chatActorId,
  deskAvailability,
  deskMetrics,
  deskStages,
  hasConversationOpenedBefore,
  hasOpenedChat,
  isConversationStatus,
  normalizeDeskJid,
  planConversationStatus,
  validDeskDate,
} from '@api/services/desk.logic';
import { assignWaitingDeskTicket } from '@api/services/desk.service';
import { getManagerPrincipal } from '@api/services/manager-saas.service';
import { Prisma } from '@prisma/client';
import { Request, Response, Router } from 'express';

export const deskRouter = Router({ mergeParams: true });
const fail = (res: Response, status: number, message: string) => res.status(status).json({ error: message });
async function scope(req: Request, res: Response) {
  const actor = getManagerPrincipal(req);
  if (!actor || (actor.role !== 'superadmin' && !actor.companyId)) {
    fail(res, 401, 'Sessão inválida');
    return null;
  }
  const instance = await prismaRepository.instance.findFirst({
    where: { id: req.params.instanceId, ...(actor.role === 'superadmin' ? {} : { companyId: actor.companyId }) },
    select: { id: true, companyId: true },
  });
  if (!instance) {
    fail(res, 404, 'Instância não encontrada');
    return null;
  }
  return { actor, instance };
}
function isAdmin(actor: { role: string }) {
  return actor.role === 'admin' || actor.role === 'superadmin';
}
const text = (value: unknown, max: number) =>
  typeof value === 'string' && value.trim() && value.trim().length <= max ? value.trim() : null;
const ticketKey = (instanceId: string, remoteJid: string) => ({ instanceId_remoteJid: { instanceId, remoteJid } });

deskRouter.get('/', async (req, res) => {
  const s = await scope(req, res);
  if (!s) return;
  const instanceId = s.instance.id;
  const [departments, agents, tickets, tasks, counts] = await Promise.all([
    prismaRepository.deskDepartment.findMany({ where: { instanceId }, orderBy: { name: 'asc' } }),
    s.instance.companyId
      ? prismaRepository.managerUser.findMany({
          where: { companyId: s.instance.companyId, active: true },
          select: { id: true, name: true, deskAgent: { select: { availability: true } } },
          orderBy: { name: 'asc' },
        })
      : [],
    prismaRepository.deskTicket.findMany({
      where: { instanceId },
      orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }],
      take: 500,
    }),
    prismaRepository.deskTask.findMany({
      where: { instanceId, ...(isAdmin(s.actor) ? {} : { creatorId: s.actor.userId }) },
      orderBy: { dueAt: 'asc' },
      take: 200,
    }),
    prismaRepository.deskTicket.groupBy({
      by: ['status', 'departmentId', 'assigneeId'],
      where: { instanceId },
      _count: { _all: true },
    }),
  ]);
  const recent = await prismaRepository.deskTicket.findMany({
    where: { instanceId, openedAt: { gte: new Date(Date.now() - 30 * 86400000) } },
    select: { openedAt: true, firstResponseAt: true, closedAt: true },
    orderBy: { openedAt: 'desc' },
    take: 5000,
  });
  return res.json({
    departments,
    agents,
    tickets,
    tasks,
    counts,
    metrics: deskMetrics(recent),
    metricsSample: recent.length,
  });
});

deskRouter.get('/preferences', async (req, res) => {
  const s = await scope(req, res);
  if (!s) return;
  return res.json(
    await prismaRepository.deskTicket.findMany({
      where: { instanceId: s.instance.id, OR: [{ pinned: true }, { archived: true }, { muted: true }] },
      select: { remoteJid: true, pinned: true, archived: true, muted: true },
      take: 5000,
    }),
  );
});

// One compact read per batch of visible contact conversations, not one request per row.
const openingEventKinds = ['chat_opened', 'incoming_reopened'];
const conversationStatusSelect = {
  remoteJid: true,
  status: true,
  version: true,
  assigneeId: true,
  chatOpenedBy: true,
  chatOpenedAt: true,
  firstResponseAt: true,
  events: { where: { kind: { in: openingEventKinds } }, take: 1, select: { id: true } },
} as const;
type ConversationStatusSelection = Prisma.DeskTicketGetPayload<{ select: typeof conversationStatusSelect }>;
function conversationStatusView(record: ConversationStatusSelection) {
  const { events, firstResponseAt, ...status } = record;
  return { ...status, hasOpenedBefore: hasConversationOpenedBefore({ ...status, events, firstResponseAt }) };
}
async function readConversationStatus(id: string) {
  const record = await prismaRepository.deskTicket.findUnique({ where: { id }, select: conversationStatusSelect });
  return record ? conversationStatusView(record) : null;
}
deskRouter.post('/conversation-statuses', async (req, res) => {
  const s = await scope(req, res);
  if (!s) return;
  const raw = req.body?.remoteJids;
  if (!Array.isArray(raw) || raw.length > 500 || raw.some((jid) => !normalizeDeskJid(jid)))
    return fail(res, 400, 'Conversas inválidas');
  const jids = [...new Set<string>(raw.map((jid) => normalizeDeskJid(jid)!))];
  res.set('Cache-Control', 'private, no-store');
  if (!jids.length) return res.json([]);
  const records = await prismaRepository.deskTicket.findMany({
    where: { instanceId: s.instance.id, remoteJid: { in: jids } },
    select: conversationStatusSelect,
  });
  const ids = [...new Set(records.flatMap((r) => (r.assigneeId ? [r.assigneeId] : [])))];
  const users =
    ids.length && s.instance.companyId
      ? await prismaRepository.managerUser.findMany({
          where: { companyId: s.instance.companyId, id: { in: ids } },
          select: { id: true, name: true },
        })
      : [];
  const names = new Map(users.map((u) => [u.id, u.name]));
  return res.json(
    records.map((r) => ({
      ...conversationStatusView(r),
      assigneeName: r.assigneeId
        ? names.get(r.assigneeId) || 'Usuário removido'
        : r.chatOpenedBy === 'global'
          ? 'Superadministrador'
          : null,
    })),
  );
});

deskRouter.patch('/conversation-status/:jid', async (req, res) => {
  const s = await scope(req, res);
  if (!s) return;
  const jid = normalizeDeskJid(req.params.jid);
  const status = req.body?.status;
  const version = req.body?.version;
  if (!jid || !isConversationStatus(status) || (version !== null && (!Number.isInteger(version) || version < 0)))
    return fail(res, 400, 'Status ou versão inválidos');
  const [ticket, chat, contact] = await Promise.all([
    prismaRepository.deskTicket.findUnique({ where: ticketKey(s.instance.id, jid) }),
    prismaRepository.chat.findUnique({ where: ticketKey(s.instance.id, jid), select: { id: true } }),
    prismaRepository.contact.findFirst({ where: { instanceId: s.instance.id, remoteJid: jid }, select: { id: true } }),
  ]);
  if (!chat && !contact) return fail(res, 404, 'Contato ou conversa não encontrado');
  if ((ticket?.version ?? null) !== version)
    return fail(res, 409, 'Conversa atualizada por outro usuário. Atualize e tente novamente.');
  if (
    !canSetConversationStatus(s.actor, ticket) ||
    (!isAdmin(s.actor) &&
      ticket?.chatOpenedBy &&
      ticket.chatOpenedBy !== chatActorId(s.actor) &&
      ticket.status !== 'closed')
  )
    return fail(res, 403, 'Atendimento pertence a outro atendente');

  // Department membership still protects an unassigned conversation and any new claim.
  const actorId = s.actor.userId;
  if (ticket?.departmentId && actorId && (!isAdmin(s.actor) || (status === 'active' && !ticket.assigneeId))) {
    const department = await prismaRepository.deskDepartment.findFirst({
      where: { id: ticket.departmentId, instanceId: s.instance.id },
    });
    if (department && !department.members.includes(actorId))
      return fail(res, 403, 'Atendente não pertence ao departamento');
  }
  const now = new Date();
  if (ticket?.status === status && !(status === 'active' && !ticket.assigneeId && actorId)) {
    return res.json(await readConversationStatus(ticket.id));
  }
  const change = {
    ...planConversationStatus(ticket, status, actorId, now),
    chatOpenedBy: null,
    chatOpenedAt: null,
    awaitingReopen: false,
  };
  const detail = { from: ticket?.status || null, to: status, previousAssigneeId: ticket?.assigneeId || null };
  if (!ticket) {
    try {
      const created = await prismaRepository.deskTicket.create({
        data: {
          instanceId: s.instance.id,
          remoteJid: jid,
          ...change,
          events: { create: { kind: 'conversation_status', actorId, detail } },
        },
        select: conversationStatusSelect,
      });
      return res.json(conversationStatusView(created));
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
        return fail(res, 409, 'Conversa atualizada por outro usuário. Atualize e tente novamente.');
      throw e;
    }
  }
  const changed = await prismaRepository.$transaction(async (tx) => {
    const result = await tx.deskTicket.updateMany({
      where: { id: ticket.id, instanceId: s.instance.id, version: ticket.version },
      data: { ...change, version: { increment: 1 } },
    });
    if (!result.count) return false;
    await tx.deskEvent.create({ data: { ticketId: ticket.id, actorId, kind: 'conversation_status', detail } });
    return true;
  });
  if (!changed) return fail(res, 409, 'Conversa atualizada por outro usuário');
  return res.json(await readConversationStatus(ticket.id));
});

// Claim and explicitly open the conversation in one versioned transaction.
deskRouter.post('/conversation-open/:jid', async (req, res) => {
  const s = await scope(req, res);
  if (!s) return;
  const jid = normalizeDeskJid(req.params.jid);
  const version = req.body?.version;
  if (!jid || (version !== null && (!Number.isInteger(version) || version < 0)))
    return fail(res, 400, 'Conversa ou versão inválida');
  const [ticket, chat, contact] = await Promise.all([
    prismaRepository.deskTicket.findUnique({ where: ticketKey(s.instance.id, jid) }),
    prismaRepository.chat.findUnique({ where: ticketKey(s.instance.id, jid), select: { id: true } }),
    prismaRepository.contact.findFirst({ where: { instanceId: s.instance.id, remoteJid: jid }, select: { id: true } }),
  ]);
  if (!chat && !contact) return fail(res, 404, 'Contato ou conversa não encontrado');
  if ((ticket?.version ?? null) !== version)
    return fail(res, 409, 'Conversa atualizada por outro usuário. Tente novamente.');
  if (!canOpenChat(s.actor, ticket))
    return fail(res, 403, 'Atendimento pertence a outro atendente. Solicite a transferência.');
  const actorId = s.actor.userId;
  const targetId = req.body?.assigneeId;
  const assigning = targetId !== undefined;
  if (
    assigning &&
    (!isAdmin(s.actor) ||
      typeof targetId !== 'string' ||
      !s.instance.companyId ||
      !(await prismaRepository.managerUser.findFirst({
        where: { id: targetId, companyId: s.instance.companyId, active: true },
        select: { id: true },
      })))
  )
    return fail(res, 403, 'Somente administradores podem atribuir a um atendente ativo da empresa');
  if (ticket?.departmentId && actorId && !isAdmin(s.actor) && ticket.assigneeId !== actorId) {
    const department = await prismaRepository.deskDepartment.findFirst({
      where: { id: ticket.departmentId, instanceId: s.instance.id },
    });
    if (department && !department.members.includes(actorId))
      return fail(res, 403, 'Atendente não pertence ao departamento');
  }
  if (!assigning && ticket && hasOpenedChat(s.actor, ticket)) return res.json(await readConversationStatus(ticket.id));
  const now = new Date();
  const change = {
    ...planConversationStatus(ticket, 'active', actorId, now),
    assigneeId: assigning ? targetId : actorId || null,
    assignedAt: now,
    awaitingReopen: false,
    chatOpenedBy: assigning ? null : chatActorId(s.actor),
    chatOpenedAt: assigning ? null : now,
  };
  const detail = {
    previousStatus: ticket?.status || null,
    previousAssigneeId: ticket?.assigneeId || null,
    to: assigning ? targetId : actorId || null,
  };
  const kind = assigning ? 'transfer' : 'chat_opened';
  if (!ticket) {
    try {
      const created = await prismaRepository.deskTicket.create({
        data: { instanceId: s.instance.id, remoteJid: jid, ...change, events: { create: { kind, actorId, detail } } },
        select: conversationStatusSelect,
      });
      return res.json(conversationStatusView(created));
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
        return fail(res, 409, 'Conversa aberta por outro usuário. Atualize e tente novamente.');
      throw e;
    }
  }
  const changed = await prismaRepository.$transaction(async (tx) => {
    const result = await tx.deskTicket.updateMany({
      where: { id: ticket.id, instanceId: s.instance.id, version: ticket.version },
      data: { ...change, version: { increment: 1 } },
    });
    if (!result.count) return false;
    await tx.deskEvent.create({ data: { ticketId: ticket.id, actorId, kind, detail } });
    return true;
  });
  if (!changed) return fail(res, 409, 'Conversa aberta por outro usuário. Atualize e tente novamente.');
  return res.json(await readConversationStatus(ticket.id));
});

deskRouter.get('/conversation-agents', async (req, res) => {
  const s = await scope(req, res);
  if (!s) return;
  if (!isAdmin(s.actor)) return fail(res, 403, 'Apenas administradores');
  if (!s.instance.companyId) return res.json([]);
  return res.json(
    await prismaRepository.managerUser.findMany({
      where: { companyId: s.instance.companyId, active: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }),
  );
});

// Requests are private administrative timeline entries, not WhatsApp messages.
type TransferDetail = {
  requesterId: string;
  requesterName: string;
  ownerId: string;
  ownerName: string;
  openedAt: string;
  status: string;
};
function transferDetail(value: Prisma.JsonValue): TransferDetail {
  return value as unknown as TransferDetail;
}
deskRouter.get('/transfer-requests/:jid', async (req, res) => {
  const s = await scope(req, res);
  if (!s) return;
  const jid = normalizeDeskJid(req.params.jid);
  if (!jid) return fail(res, 400, 'Conversa inválida');
  const ticket = await prismaRepository.deskTicket.findUnique({ where: ticketKey(s.instance.id, jid) });
  if (!ticket) return res.json([]);
  const events = await prismaRepository.deskEvent.findMany({
    where: { ticketId: ticket.id, kind: 'transfer_request' },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  const id = chatActorId(s.actor);
  res.set('Cache-Control', 'private, no-store');
  return res.json(
    events.flatMap((event) => {
      const d = transferDetail(event.detail);
      if (!isAdmin(s.actor) && id !== d.ownerId && id !== d.requesterId) return [];
      const current =
        ticket.status === 'active' &&
        ticket.chatOpenedBy === d.ownerId &&
        ticket.chatOpenedAt?.toISOString() === d.openedAt;
      const status = d.status === 'pending' && !current ? 'expired' : d.status;
      return [
        { id: event.id, ...d, status, createdAt: event.createdAt, canDecide: status === 'pending' && id === d.ownerId },
      ];
    }),
  );
});
deskRouter.post('/transfer-requests/:jid', async (req, res) => {
  const s = await scope(req, res);
  if (!s) return;
  const jid = normalizeDeskJid(req.params.jid);
  const actorId = s.actor.userId;
  if (!jid || !actorId || !s.instance.companyId) return fail(res, 400, 'Conversa ou usuário inválido');
  const ticket = await prismaRepository.deskTicket.findUnique({ where: ticketKey(s.instance.id, jid) });
  if (
    !ticket ||
    ticket.status !== 'active' ||
    !ticket.chatOpenedBy ||
    !ticket.chatOpenedAt ||
    ticket.chatOpenedBy === actorId
  )
    return fail(res, 409, 'Não existe outro atendimento aberto');
  if (
    ticket.departmentId &&
    !isAdmin(s.actor) &&
    !(await prismaRepository.deskDepartment.findFirst({
      where: { id: ticket.departmentId, instanceId: s.instance.id, members: { has: actorId } },
      select: { id: true },
    }))
  )
    return fail(res, 403, 'Atendente não pertence ao departamento');
  const users = await prismaRepository.managerUser.findMany({
    where: { companyId: s.instance.companyId, id: { in: [actorId, ticket.chatOpenedBy] } },
    select: { id: true, name: true },
  });
  const detail: TransferDetail = {
    requesterId: actorId,
    requesterName: users.find((u) => u.id === actorId)?.name || 'Atendente',
    ownerId: ticket.chatOpenedBy,
    ownerName: users.find((u) => u.id === ticket.chatOpenedBy)?.name || 'Superadministrador',
    openedAt: ticket.chatOpenedAt.toISOString(),
    status: 'pending',
  };
  const changed = await prismaRepository.$transaction(async (tx) => {
    const result = await tx.deskTicket.updateMany({
      where: { id: ticket.id, version: ticket.version },
      data: { version: { increment: 1 } },
    });
    if (!result.count) return false;
    const existing = await tx.deskEvent.findFirst({
      where: {
        ticketId: ticket.id,
        kind: 'transfer_request',
        actorId,
        AND: [
          { detail: { path: ['status'], equals: 'pending' } },
          { detail: { path: ['openedAt'], equals: detail.openedAt } },
        ],
      },
    });
    if (!existing)
      await tx.deskEvent.create({ data: { ticketId: ticket.id, actorId, kind: 'transfer_request', detail } });
    return true;
  });
  return changed ? res.sendStatus(204) : fail(res, 409, 'Atendimento atualizado. Tente novamente.');
});
deskRouter.post('/transfer-requests/:jid/:requestId', async (req, res) => {
  const s = await scope(req, res);
  if (!s) return;
  const jid = normalizeDeskJid(req.params.jid);
  const decision = req.body?.decision;
  if (!jid || !['accepted', 'declined'].includes(decision)) return fail(res, 400, 'Decisão inválida');
  const ticket = await prismaRepository.deskTicket.findUnique({ where: ticketKey(s.instance.id, jid) });
  if (!ticket) return fail(res, 404, 'Atendimento não encontrado');
  const event = await prismaRepository.deskEvent.findFirst({
    where: { id: req.params.requestId, ticketId: ticket.id, kind: 'transfer_request' },
  });
  if (!event) return fail(res, 404, 'Pedido não encontrado');
  const detail = transferDetail(event.detail);
  if (chatActorId(s.actor) !== detail.ownerId) return fail(res, 403, 'Somente o responsável pode responder');
  if (
    detail.status !== 'pending' ||
    ticket.status !== 'active' ||
    ticket.chatOpenedBy !== detail.ownerId ||
    ticket.chatOpenedAt?.toISOString() !== detail.openedAt
  )
    return fail(res, 409, 'Pedido não está mais pendente');
  if (decision === 'accepted') {
    const target = await prismaRepository.managerUser.findFirst({
      where: { id: detail.requesterId, companyId: s.instance.companyId || '', active: true },
    });
    if (!target) return fail(res, 409, 'Atendente indisponível');
    if (
      ticket.departmentId &&
      !(await prismaRepository.deskDepartment.findFirst({
        where: { id: ticket.departmentId, instanceId: s.instance.id, members: { has: target.id } },
      }))
    )
      return fail(res, 403, 'Atendente não pertence ao departamento');
  }
  const changed = await prismaRepository.$transaction(async (tx) => {
    const result = await tx.deskTicket.updateMany({
      where: { id: ticket.id, version: ticket.version },
      data: {
        version: { increment: 1 },
        ...(decision === 'accepted'
          ? {
              assigneeId: detail.requesterId,
              assignedAt: new Date(),
              chatOpenedBy: null,
              chatOpenedAt: null,
              awaitingReopen: false,
            }
          : {}),
      },
    });
    if (!result.count) return false;
    await tx.deskEvent.update({ where: { id: event.id }, data: { detail: { ...detail, status: decision } } });
    await tx.deskEvent.create({
      data: {
        ticketId: ticket.id,
        actorId: s.actor.userId,
        kind: 'transfer_decision',
        detail: { requestId: event.id, decision, ...detail, status: decision },
      },
    });
    return true;
  });
  return changed ? res.sendStatus(204) : fail(res, 409, 'Atendimento atualizado. Tente novamente.');
});

deskRouter.post('/departments', async (req, res) => {
  const s = await scope(req, res);
  if (!s) return;
  if (!isAdmin(s.actor)) return fail(res, 403, 'Apenas administradores');
  const name = text(req.body?.name, 100);
  const raw = req.body?.members;
  if (!name || !Array.isArray(raw) || raw.length > 100 || raw.some((v) => typeof v !== 'string'))
    return fail(res, 400, 'Departamento inválido');
  const members = [...new Set<string>(raw)];
  const count = s.instance.companyId
    ? await prismaRepository.managerUser.count({
        where: { companyId: s.instance.companyId, active: true, id: { in: members } },
      })
    : 0;
  if (count !== members.length) return fail(res, 400, 'Atendente inválido para esta empresa');
  const department = await prismaRepository.deskDepartment.upsert({
    where: { instanceId_name: { instanceId: s.instance.id, name } },
    create: { instanceId: s.instance.id, name, members, autoAssign: req.body.autoAssign === true },
    update: { members, autoAssign: req.body.autoAssign === true },
  });
  return res.json(department);
});

deskRouter.put('/availability', async (req, res) => {
  const s = await scope(req, res);
  if (!s) return;
  if (!s.actor.userId) return fail(res, 400, 'Entre com uma conta de atendente');
  const availability = req.body?.availability;
  if (!deskAvailability.includes(availability)) return fail(res, 400, 'Status inválido');
  return res.json(
    await prismaRepository.deskAgent.upsert({
      where: { userId: s.actor.userId },
      create: { userId: s.actor.userId, availability },
      update: { availability },
    }),
  );
});

deskRouter.get('/ticket/:jid', async (req, res) => {
  const s = await scope(req, res);
  if (!s) return;
  const jid = normalizeDeskJid(req.params.jid);
  if (!jid) return fail(res, 400, 'Contato inválido');
  const ticket = await prismaRepository.deskTicket.findUnique({ where: ticketKey(s.instance.id, jid) });
  if (!ticket) return res.json({ ticket: null, events: [], marks: [] });
  const [events, marks] = await Promise.all([
    prismaRepository.deskEvent.findMany({ where: { ticketId: ticket.id }, orderBy: { createdAt: 'desc' }, take: 100 }),
    prismaRepository.deskMessageMark.findMany({ where: { instanceId: s.instance.id, remoteJid: jid }, take: 500 }),
  ]);
  return res.json({
    ticket,
    events: events.filter(
      (event) =>
        !['transfer_request', 'transfer_decision'].includes(event.kind) ||
        isAdmin(s.actor) ||
        (event.kind === 'transfer_request' &&
          [transferDetail(event.detail).ownerId, transferDetail(event.detail).requesterId].includes(
            chatActorId(s.actor) || '',
          )),
    ),
    marks,
  });
});

deskRouter.post('/ticket/:jid', async (req, res) => {
  const s = await scope(req, res);
  if (!s) return;
  const jid = normalizeDeskJid(req.params.jid);
  if (!jid) return fail(res, 400, 'Contato inválido');
  const contact = await prismaRepository.contact.findFirst({
    where: { instanceId: s.instance.id, remoteJid: jid },
    select: { id: true },
  });
  const chat = await prismaRepository.chat.findUnique({ where: ticketKey(s.instance.id, jid), select: { id: true } });
  if (!chat && !contact) return fail(res, 404, 'Contato ou conversa não encontrado');
  const body = req.body || {};
  const action = body.action;
  const ticket = await prismaRepository.deskTicket.findUnique({ where: ticketKey(s.instance.id, jid) });
  if (!ticket) {
    if (action !== 'open') return fail(res, 409, 'Abra o atendimento primeiro');
    const departmentId = body.departmentId || null;
    if (departmentId !== null && typeof departmentId !== 'string') return fail(res, 400, 'Departamento inválido');
    if (
      departmentId &&
      !(await prismaRepository.deskDepartment.findFirst({ where: { id: departmentId, instanceId: s.instance.id } }))
    )
      return fail(res, 400, 'Departamento inválido');
    // Unique constraint handles simultaneous creation. Only one opened event is written.
    try {
      const created = await prismaRepository.deskTicket.create({
        data: {
          instanceId: s.instance.id,
          remoteJid: jid,
          departmentId,
          events: { create: { kind: 'opened', actorId: s.actor.userId, detail: { departmentId } } },
        },
      });
      await assignWaitingDeskTicket(created.id);
      return res.json(await prismaRepository.deskTicket.findUnique({ where: { id: created.id } }));
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
        return fail(res, 409, 'Atendimento já aberto. Atualize a página.');
      throw e;
    }
  }
  if (!Number.isInteger(body.version) || body.version !== ticket.version)
    return fail(res, 409, 'Atendimento atualizado por outro usuário. Atualize e tente novamente.');
  const actorId = s.actor.userId;
  if (action === 'claim' && !canOpenChat(s.actor, ticket))
    return fail(res, 403, 'Atendimento pertence a outro atendente');
  if (action === 'claim' ? !canClaimTicket(s.actor, ticket) : !canManageTicket(s.actor, ticket))
    return fail(res, 403, 'Atendimento pertence a outro atendente');
  let change: Prisma.DeskTicketUpdateManyMutationInput = {};
  let detail: Prisma.InputJsonObject = {};
  const now = new Date();
  switch (action) {
    case 'claim':
    case 'transfer': {
      const target = action === 'claim' ? actorId : body.assigneeId;
      if (!target || ticket.status === 'closed' || !s.instance.companyId)
        return fail(res, 400, 'Atendente inválido ou atendimento encerrado');
      const user = await prismaRepository.managerUser.findFirst({
        where: { id: target, companyId: s.instance.companyId, active: true },
        select: { id: true },
      });
      if (!user) return fail(res, 400, 'Atendente inválido para esta empresa');
      if (ticket.departmentId && !isAdmin(s.actor)) {
        const department = await prismaRepository.deskDepartment.findFirst({
          where: { id: ticket.departmentId, instanceId: s.instance.id },
        });
        if (department && !department.members.includes(user.id))
          return fail(res, 403, 'Atendente não pertence ao departamento. Transfira para a fila do setor primeiro.');
      }
      change = {
        assigneeId: user.id,
        status: 'active',
        assignedAt: now,
        chatOpenedBy: null,
        chatOpenedAt: null,
        awaitingReopen: false,
      };
      detail = { from: ticket.assigneeId, to: user.id };
      break;
    }
    case 'queue': {
      if (body.departmentId && typeof body.departmentId !== 'string') return fail(res, 400, 'Departamento inválido');
      const dept = body.departmentId
        ? await prismaRepository.deskDepartment.findFirst({
            where: { id: body.departmentId, instanceId: s.instance.id },
          })
        : null;
      if (body.departmentId && !dept) return fail(res, 400, 'Departamento inválido');
      change = {
        departmentId: dept?.id || null,
        assigneeId: null,
        status: 'waiting',
        assignedAt: null,
        closedAt: null,
        chatOpenedBy: null,
        chatOpenedAt: null,
        awaitingReopen: false,
      };
      if (ticket.status === 'closed')
        Object.assign(change, { openedAt: now, firstResponseAt: null, satisfaction: null });
      detail = { from: ticket.assigneeId, departmentId: dept?.id || null };
      break;
    }
    case 'close':
      if (ticket.status === 'closed') return fail(res, 409, 'Atendimento já encerrado');
      change = { status: 'closed', closedAt: now, chatOpenedBy: null, chatOpenedAt: null, awaitingReopen: false };
      break;
    case 'note': {
      const note = text(body.note, 4000);
      if (!note) return fail(res, 400, 'Nota inválida');
      detail = { note };
      break;
    }
    case 'stage':
      if (!deskStages.includes(body.stage)) return fail(res, 400, 'Etapa inválida');
      change = { stage: body.stage };
      detail = { stage: body.stage };
      break;
    case 'preferences':
      for (const k of ['pinned', 'archived', 'muted'] as const) if (typeof body[k] === 'boolean') change[k] = body[k];
      detail = {
        ...(typeof body.pinned === 'boolean' ? { pinned: body.pinned } : {}),
        ...(typeof body.archived === 'boolean' ? { archived: body.archived } : {}),
        ...(typeof body.muted === 'boolean' ? { muted: body.muted } : {}),
      };
      break;
    case 'fields': {
      const fields = body.fields;
      if (
        !fields ||
        typeof fields !== 'object' ||
        Array.isArray(fields) ||
        Object.entries(fields).length > 30 ||
        Object.entries(fields).some(
          ([k, v]) => !/^[a-zA-Z0-9_ -]{1,60}$/.test(k) || typeof v !== 'string' || v.length > 500,
        )
      )
        return fail(res, 400, 'Campos inválidos');
      change = { customFields: fields };
      break;
    }
    case 'rating':
      if (ticket.status !== 'closed' || !Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5)
        return fail(res, 400, 'Avaliação inválida');
      change = { satisfaction: body.rating };
      detail = { rating: body.rating, source: 'manual' };
      break;
    default:
      return fail(res, 400, 'Ação inválida');
  }
  const changed = await prismaRepository.$transaction(async (tx) => {
    const result = await tx.deskTicket.updateMany({
      where: { id: ticket.id, instanceId: s.instance.id, version: ticket.version },
      data: { ...change, version: { increment: 1 } },
    });
    if (!result.count) return false;
    await tx.deskEvent.create({ data: { ticketId: ticket.id, kind: action, actorId, detail } });
    return true;
  });
  if (!changed) return fail(res, 409, 'Atendimento atualizado por outro usuário');
  if (action === 'queue') await assignWaitingDeskTicket(ticket.id);
  return res.json(await prismaRepository.deskTicket.findUnique({ where: { id: ticket.id } }));
});

deskRouter.post('/tasks', async (req, res) => {
  const s = await scope(req, res);
  if (!s) return;
  const jid = normalizeDeskJid(req.body?.remoteJid),
    body = text(req.body?.body, 4000),
    dueAt = validDeskDate(req.body?.dueAt);
  if (!jid || !body || !dueAt || !['message', 'reminder'].includes(req.body.kind))
    return fail(res, 400, 'Tarefa inválida');
  const ticket = await prismaRepository.deskTicket.findUnique({ where: ticketKey(s.instance.id, jid) });
  if (!ticket || !canManageTicket(s.actor, ticket))
    return fail(res, 403, 'Assuma a conversa antes de criar uma tarefa');
  if (
    req.body.kind === 'message' &&
    ticket.status !== 'closed' &&
    s.actor.userId &&
    ticket.assigneeId !== s.actor.userId
  )
    return fail(res, 409, 'Assuma a conversa antes de agendar');
  return res.status(201).json(
    await prismaRepository.deskTask.create({
      data: {
        instanceId: s.instance.id,
        remoteJid: jid,
        creatorId: s.actor.userId,
        kind: req.body.kind,
        body,
        dueAt,
      },
    }),
  );
});
deskRouter.patch('/tasks/:id', async (req, res) => {
  const s = await scope(req, res);
  if (!s) return;
  const status = req.body?.status;
  if (!['cancelled', 'done'].includes(status)) return fail(res, 400, 'Status inválido');
  const r = await prismaRepository.deskTask.updateMany({
    where: {
      id: req.params.id,
      instanceId: s.instance.id,
      status: 'pending',
      ...(status === 'done' ? { kind: 'reminder' } : {}),
      ...(isAdmin(s.actor) ? {} : { creatorId: s.actor.userId }),
    },
    data: { status },
  });
  if (!r.count) return fail(res, 409, 'Tarefa indisponível');
  return res.json({ ok: true });
});

deskRouter.get('/history/:jid', async (req, res) => {
  const s = await scope(req, res);
  if (!s) return;
  const jid = normalizeDeskJid(req.params.jid);
  if (!jid) return fail(res, 400, 'Contato inválido');
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 200) : '';
  const page = Math.max(1, Math.min(1000, Number(req.query.page) || 1));
  const where: Prisma.MessageWhereInput = {
    instanceId: s.instance.id,
    AND: [
      { key: { path: ['remoteJid'], equals: jid } },
      ...(q
        ? [
            {
              OR: [
                { message: { path: ['conversation'], string_contains: q } },
                { message: { path: ['extendedTextMessage', 'text'], string_contains: q } },
                { message: { path: ['imageMessage', 'caption'], string_contains: q } },
                { message: { path: ['videoMessage', 'caption'], string_contains: q } },
              ],
            },
          ]
        : []),
    ],
  };
  const rows = await prismaRepository.message.findMany({
    where,
    orderBy: [{ messageTimestamp: 'desc' }, { id: 'desc' }],
    skip: (Math.floor(page) - 1) * 100,
    take: 101,
    select: {
      key: true,
      message: true,
      messageTimestamp: true,
      messageType: true,
      status: true,
      managerSenderName: true,
    },
  });
  // Never return inline media base64 or payment payloads in a text export.
  const messages = rows.slice(0, 100).map((r) => {
    const m = r.message as Record<string, any>,
      k = r.key as Record<string, any>;
    return {
      id: k?.id,
      fromMe: k?.fromMe === true,
      timestamp: r.messageTimestamp,
      type: r.messageType,
      status: r.status,
      sender: r.managerSenderName,
      text: String(
        m?.conversation ||
          m?.extendedTextMessage?.text ||
          m?.imageMessage?.caption ||
          m?.videoMessage?.caption ||
          m?.documentMessage?.caption ||
          '',
      ).slice(0, 12000),
    };
  });
  return res.json({ messages, hasMore: rows.length > 100 });
});

deskRouter.put('/mark/:jid/:keyId', async (req, res) => {
  const s = await scope(req, res);
  if (!s) return;
  const jid = normalizeDeskJid(req.params.jid);
  if (!jid || !text(req.params.keyId, 100)) return fail(res, 400, 'Mensagem inválida');
  const stored = await prismaRepository.message.findFirst({
    where: {
      instanceId: s.instance.id,
      AND: [{ key: { path: ['remoteJid'], equals: jid } }, { key: { path: ['id'], equals: req.params.keyId } }],
    },
    select: { id: true },
  });
  if (!stored) return fail(res, 404, 'Mensagem não encontrada');
  const data = {
    ...(typeof req.body?.pinned === 'boolean' ? { pinned: req.body.pinned } : {}),
    ...(typeof req.body?.favorite === 'boolean' ? { favorite: req.body.favorite } : {}),
  };
  return res.json(
    await prismaRepository.deskMessageMark.upsert({
      where: { instanceId_remoteJid_keyId: { instanceId: s.instance.id, remoteJid: jid, keyId: req.params.keyId } },
      create: { instanceId: s.instance.id, remoteJid: jid, keyId: req.params.keyId, ...data },
      update: data,
    }),
  );
});
