import { prismaRepository, waMonitor } from '@api/server.module';
import {
  automationDecision,
  AutomationDefinition,
  AutomationNode,
  automationVariables,
  matchesAutomationKeyword,
  nextAutomationNode,
  parseAutomationDefinition,
  renderAutomationText,
} from '@api/services/automation.definition';
import { parseAutomationButtonId } from '@api/services/automation-reply';
import { handoffDeskTicket } from '@api/services/desk.service';
import { Logger } from '@config/logger.config';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';

const logger = new Logger('Automation');

async function finalizeConversation(instanceId: string, remoteJid: string, openedAt: Date) {
  await prismaRepository.chat.updateMany({
    where: { instanceId, remoteJid, automationOpenedAt: openedAt },
    data: { finalizedAt: new Date() },
  });
}

function outboundButtonId(sessionId: string, step: number, buttonId: string) {
  return `af_${sessionId}_${step}_${buttonId}`;
}

async function sendNode(
  instanceName: string,
  remoteJid: string,
  sessionId: string,
  step: number,
  node: AutomationNode,
  business: boolean,
) {
  const channel = waMonitor.waInstances[instanceName];
  if (!channel) throw new Error('Instância desconectada');
  const sent =
    node.kind === 'buttons'
      ? await channel.buttonMessage({
          number: remoteJid,
          title: business ? `${node.title}\n\n${node.body}` : node.title,
          description: business ? undefined : node.body,
          buttons: node.buttons.map((button) => ({
            type: 'reply' as const,
            displayText: button.label,
            id: outboundButtonId(sessionId, step, button.id),
          })),
        })
      : await channel.textMessage({ number: remoteJid, text: node.body });
  const messageId = sent?.key?.id;
  if (!messageId) throw new Error('WhatsApp não retornou o ID da mensagem');
  return messageId as string;
}

// Every automatic transition is persisted before its side effect; never retry an uncertain send.
async function runAutomation(
  instanceName: string,
  session: { id: string; flowId: string; instanceId: string; remoteJid: string; createdAt: Date },
  definition: AutomationDefinition,
  node: AutomationNode,
  step: number,
  business: boolean,
  storedVariables: unknown,
) {
  const variables = automationVariables(storedVariables);
  let current: AutomationNode | null = node;
  let messageId: string | null = null;
  for (let hops = 0; current && hops < 50 && step < 1000; hops++, step++) {
    const claimed = await prismaRepository.automationSession.updateMany({
      where: { id: session.id, status: 'sending' },
      data: { currentNodeId: current.id, step, variables },
    });
    if (!claimed.count) return { sessionId: session.id, messageId, status: 'interrupted' };
    const event = await prismaRepository.automationExecutionEvent.create({
      data: { flowId: session.flowId, sessionId: session.id, nodeId: current.id, step, status: 'sending' },
    });
    try {
      let port = 'next';
      if (current.kind === 'set') {
        if (!current.variable) throw new Error('Variável inválida');
        if (!Object.prototype.hasOwnProperty.call(variables, current.variable) && Object.keys(variables).length >= 100)
          throw new Error('Limite de variáveis');
        variables[current.variable] = renderAutomationText(current.value || '', variables);
      } else if (current.kind === 'condition') {
        port = automationDecision(current, variables);
      } else if (current.kind === 'handoff') {
        await handoffDeskTicket(session.instanceId, session.remoteJid, current.departmentId);
      } else {
        const rendered = {
          ...current,
          title: renderAutomationText(current.title, variables),
          body: renderAutomationText(current.body, variables),
        };
        if (
          !rendered.body.trim() ||
          (current.kind === 'buttons' &&
            (!rendered.title.trim() || rendered.title.length + rendered.body.length + 2 > 1024))
        )
          throw new Error('Mensagem renderizada inválida');
        messageId = await sendNode(instanceName, session.remoteJid, session.id, step, rendered, business);
      }
      const waiting = current.kind === 'buttons' || current.kind === 'input';
      const terminal = current.kind === 'text' || current.kind === 'handoff';
      if (waiting || terminal) {
        const status = waiting ? 'waiting' : 'completed';
        const changed = await prismaRepository.automationSession.updateMany({
          where: { id: session.id, status: 'sending' },
          data: { status, messageId, variables },
        });
        await prismaRepository.automationExecutionEvent.update({
          where: { id: event.id },
          data: { status: changed.count ? status : 'interrupted' },
        });
        if (changed.count && current.kind === 'text' && definition.finishConversation)
          await finalizeConversation(session.instanceId, session.remoteJid, session.createdAt);
        return { sessionId: session.id, messageId, status: changed.count ? status : 'interrupted' };
      }
      await prismaRepository.automationExecutionEvent.update({
        where: { id: event.id },
        data: { status: 'completed' },
      });
      current = nextAutomationNode(definition, current.id, port);
    } catch (error) {
      await prismaRepository.automationExecutionEvent.update({
        where: { id: event.id },
        data: { status: 'failed' },
      });
      throw error;
    }
  }
  throw new Error('Limite de etapas automáticas ou conexão inválida');
}

export async function startAutomation(
  instanceName: string,
  instanceId: string,
  flowId: string,
  remoteJid: string,
  business: boolean,
  requestId?: string,
) {
  const flow = await prismaRepository.automationFlow.findFirst({ where: { id: flowId, instanceId } });
  if (!flow) return null;
  if (requestId) {
    const existing = await prismaRepository.automationSession.findUnique({
      where: { instanceId_requestId: { instanceId, requestId } },
    });
    if (existing) {
      if (existing.flowId !== flowId || existing.remoteJid !== remoteJid)
        throw new Error('Identificador de envio já utilizado');
      return { sessionId: existing.id, messageId: existing.messageId, status: existing.status };
    }
  }
  const definition = parseAutomationDefinition(flow.definition);
  if (!definition) throw new Error('Fluxo inválido');
  const startNode = definition.nodes.find((node) => node.id === definition.startNodeId)!;
  // Recover stale claims only on a new explicit request; never replay an uncertain send.
  await prismaRepository.automationSession.updateMany({
    where: { instanceId, remoteJid, status: 'sending', updatedAt: { lt: new Date(Date.now() - 10 * 60_000) } },
    data: { status: 'failed' },
  });
  await prismaRepository.automationSession.deleteMany({
    where: { instanceId, remoteJid, status: { not: 'sending' } },
  });
  const session = await prismaRepository.automationSession.create({
    data: {
      instanceId,
      flowId,
      remoteJid,
      requestId,
      definition: definition as unknown as Prisma.InputJsonValue,
      currentNodeId: startNode.id,
      status: 'sending',
    },
  });
  try {
    await prismaRepository.chat.upsert({
      where: { instanceId_remoteJid: { instanceId, remoteJid } },
      create: { instanceId, remoteJid, automationOpenedAt: session.createdAt },
      update: { finalizedAt: null, automationOpenedAt: session.createdAt },
    });
    return await runAutomation(instanceName, session, definition, startNode, 0, business, session.variables);
  } catch (error) {
    await prismaRepository.automationSession.updateMany({
      where: { id: session.id, status: 'sending' },
      data: { status: 'failed' },
    });
    throw error;
  }
}

export async function handleAutomationReply(input: {
  instanceName: string;
  instanceId: string;
  remoteJid: string;
  remoteJidAlt?: string;
  inboundId: string;
  replyId?: string;
  contextMessageId?: string;
  business?: boolean;
}): Promise<boolean> {
  const selected = parseAutomationButtonId(input.replyId || '');
  if (!selected || !input.inboundId) return false;
  const { sessionId, step, buttonId } = selected;
  const session = await prismaRepository.automationSession.findFirst({
    where: {
      id: sessionId,
      instanceId: input.instanceId,
      remoteJid: { in: [input.remoteJid, input.remoteJidAlt].filter(Boolean) as string[] },
    },
  });
  if (!session) return false;
  if (session.lastInboundId === input.inboundId) return true;
  if (
    session.status !== 'waiting' ||
    session.step !== step ||
    (input.contextMessageId && session.messageId !== input.contextMessageId)
  )
    return true;
  const definition = parseAutomationDefinition(session.definition);
  const node = definition?.nodes.find((item) => item.id === session.currentNodeId);
  const next = definition ? nextAutomationNode(definition, session.currentNodeId, buttonId) : null;
  if (!definition || !node || node.kind !== 'buttons' || !next) return true;
  const claimed = await prismaRepository.automationSession.updateMany({
    where: {
      id: session.id,
      status: 'waiting',
      currentNodeId: node.id,
      step: session.step,
      messageId: session.messageId,
    },
    data: { status: 'sending', lastInboundId: input.inboundId },
  });
  if (!claimed.count) return true;
  try {
    await runAutomation(
      input.instanceName,
      session,
      definition,
      next,
      step + 1,
      Boolean(input.business),
      session.variables,
    );
  } catch (error) {
    logger.error(
      `Automation send failed for session ${session.id}: ${error instanceof Error ? error.message : String(error)}`,
    );
    await prismaRepository.automationSession.updateMany({
      where: { id: session.id, status: 'sending' },
      data: { status: 'failed' },
    });
  }
  return true;
}

export async function handleAutomationInbound(input: {
  instanceName: string;
  instanceId: string;
  remoteJid: string;
  remoteJidAlt?: string;
  inboundId: string;
  replyId?: string;
  contextMessageId?: string;
  text?: string;
  business?: boolean;
}): Promise<boolean> {
  if (!input.inboundId) return false;
  const jids = [input.remoteJid, input.remoteJidAlt].filter(Boolean) as string[];
  const remoteJid = jids.find((jid) => jid.endsWith('@s.whatsapp.net')) || input.remoteJid;
  if (!/^\d{8,20}@(s\.whatsapp\.net|lid)$/.test(remoteJid)) return false;
  if (parseAutomationButtonId(input.replyId || '')) return handleAutomationReply(input);

  const active = await prismaRepository.automationSession.findFirst({
    where: { instanceId: input.instanceId, remoteJid: { in: jids }, status: { in: ['waiting', 'sending'] } },
  });
  if (active) {
    const currentRequestId = `auto_${createHash('sha256').update(input.inboundId).digest('hex').slice(0, 40)}`;
    if (active.requestId === currentRequestId) return true;
    if (active.lastInboundId === input.inboundId) return true;
    const definition = parseAutomationDefinition(active.definition);
    const node = definition?.nodes.find((item) => item.id === active.currentNodeId);
    if (definition && node?.kind === 'input' && active.status === 'waiting') {
      if (!input.text?.trim() || !node.variable) return true;
      const next = nextAutomationNode(definition, node.id, 'next');
      if (!next) return true;
      const variables = automationVariables(active.variables);
      if (Object.keys(variables).length >= 100 && !Object.prototype.hasOwnProperty.call(variables, node.variable))
        return true;
      variables[node.variable] = input.text.trim().slice(0, 4096);
      const claim = await prismaRepository.automationSession.updateMany({
        where: { id: active.id, status: 'waiting', step: active.step, currentNodeId: node.id },
        data: { status: 'sending', lastInboundId: input.inboundId, variables },
      });
      if (!claim.count) return true;
      try {
        await runAutomation(
          input.instanceName,
          active,
          definition,
          next,
          active.step + 1,
          Boolean(input.business),
          variables,
        );
      } catch {
        await prismaRepository.automationSession.updateMany({
          where: { id: active.id, status: 'sending' },
          data: { status: 'failed' },
        });
        logger.error(`Automation input failed for session ${active.id}`);
      }
      return true;
    }
    // Do not interrupt an in-flight transition or consume a concurrent reply twice.
    if (active.status === 'sending') {
      if (active.updatedAt.getTime() >= Date.now() - 10 * 60_000) return true;
      await prismaRepository.automationSession.updateMany({
        where: { id: active.id, status: 'sending', updatedAt: active.updatedAt },
        data: { status: 'failed' },
      });
      return false;
    }
    await prismaRepository.automationSession.updateMany({
      where: { id: active.id, status: 'waiting', step: active.step },
      data: { status: 'interrupted', lastInboundId: input.inboundId },
    });
    return false;
  }

  const humanTicket = await prismaRepository.deskTicket.findFirst({
    where: { instanceId: input.instanceId, remoteJid: { in: jids }, status: { in: ['waiting', 'active'] } },
    select: { id: true },
  });
  if (humanTicket) return false;

  const instance = await prismaRepository.instance.findUnique({
    where: { id: input.instanceId },
    select: { automationDefaultFlowId: true, automationTriggerMode: true, automationKeyword: true },
  });
  if (!instance?.automationDefaultFlowId || instance.automationTriggerMode === 'off') {
    await prismaRepository.chat.updateMany({
      where: { instanceId: input.instanceId, remoteJid, finalizedAt: { not: null } },
      data: { finalizedAt: null },
    });
    return false;
  }
  const requestId = `auto_${createHash('sha256').update(input.inboundId).digest('hex').slice(0, 40)}`;
  const repeatedTrigger = await prismaRepository.automationSession.findUnique({
    where: { instanceId_requestId: { instanceId: input.instanceId, requestId } },
    select: { id: true },
  });
  if (repeatedTrigger) return true;
  if (instance.automationTriggerMode === 'keyword') {
    if (!matchesAutomationKeyword(input.text, instance.automationKeyword)) {
      await prismaRepository.chat.updateMany({
        where: { instanceId: input.instanceId, remoteJid, finalizedAt: { not: null } },
        data: { finalizedAt: null },
      });
      return false;
    }
  } else if (instance.automationTriggerMode === 'new_conversation') {
    const created = await prismaRepository.chat.createMany({
      data: { instanceId: input.instanceId, remoteJid, automationOpenedAt: new Date() },
      skipDuplicates: true,
    });
    if (!created.count) {
      const reopened = await prismaRepository.chat.updateMany({
        where: {
          instanceId: input.instanceId,
          remoteJid,
          OR: [{ finalizedAt: { not: null } }, { automationOpenedAt: null }],
        },
        data: { finalizedAt: null, automationOpenedAt: new Date() },
      });
      if (!reopened.count) return false;
    }
  } else {
    return false;
  }

  try {
    const started = await startAutomation(
      input.instanceName,
      input.instanceId,
      instance.automationDefaultFlowId,
      remoteJid,
      Boolean(input.business),
      requestId,
    );
    return Boolean(started);
  } catch (error) {
    logger.error(`Automation trigger failed: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}
