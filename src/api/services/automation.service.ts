import { prismaRepository, waMonitor } from '@api/server.module';
import {
  AutomationNode,
  matchesAutomationKeyword,
  nextAutomationNode,
  parseAutomationDefinition,
} from '@api/services/automation.definition';
import { parseAutomationButtonId } from '@api/services/automation-reply';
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
  await prismaRepository.automationSession.deleteMany({ where: { instanceId, remoteJid } });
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
    const messageId = await sendNode(instanceName, remoteJid, session.id, 0, startNode, business);
    const changed = await prismaRepository.automationSession.updateMany({
      where: { id: session.id, status: 'sending' },
      data: { messageId, status: startNode.kind === 'buttons' ? 'waiting' : 'completed' },
    });
    if (changed.count && startNode.kind === 'text' && definition.finishConversation)
      await finalizeConversation(instanceId, remoteJid, session.createdAt);
    return { sessionId: session.id, messageId, status: startNode.kind === 'buttons' ? 'waiting' : 'completed' };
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
  if (!node || !next) return true;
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
    const messageId = await sendNode(
      input.instanceName,
      session.remoteJid,
      session.id,
      session.step + 1,
      next,
      Boolean(input.business),
    );
    const changed = await prismaRepository.automationSession.updateMany({
      where: { id: session.id, status: 'sending' },
      data: {
        currentNodeId: next.id,
        step: session.step + 1,
        messageId,
        status: next.kind === 'buttons' ? 'waiting' : 'completed',
      },
    });
    if (changed.count && next.kind === 'text' && definition?.finishConversation)
      await finalizeConversation(input.instanceId, session.remoteJid, session.createdAt);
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
    select: { id: true, requestId: true },
  });
  if (active) {
    const currentRequestId = `auto_${createHash('sha256').update(input.inboundId).digest('hex').slice(0, 40)}`;
    if (active.requestId === currentRequestId) return true;
    await prismaRepository.automationSession.updateMany({
      where: { id: active.id, status: { in: ['waiting', 'sending'] } },
      data: { status: 'interrupted', lastInboundId: input.inboundId },
    });
    return false;
  }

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
