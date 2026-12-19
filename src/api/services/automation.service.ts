import { prismaRepository, waMonitor } from '@api/server.module';
import { AutomationNode, nextAutomationNode, parseAutomationDefinition } from '@api/services/automation.definition';
import { parseAutomationButtonId } from '@api/services/automation-reply';
import { Logger } from '@config/logger.config';
import { Prisma } from '@prisma/client';

const logger = new Logger('Automation');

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
    const messageId = await sendNode(instanceName, remoteJid, session.id, 0, startNode, business);
    await prismaRepository.automationSession.update({
      where: { id: session.id },
      data: { messageId, status: startNode.kind === 'buttons' ? 'waiting' : 'completed' },
    });
    return { sessionId: session.id, messageId, status: startNode.kind === 'buttons' ? 'waiting' : 'completed' };
  } catch (error) {
    await prismaRepository.automationSession.update({ where: { id: session.id }, data: { status: 'failed' } });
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
    await prismaRepository.automationSession.update({
      where: { id: session.id },
      data: {
        currentNodeId: next.id,
        step: session.step + 1,
        messageId,
        status: next.kind === 'buttons' ? 'waiting' : 'completed',
      },
    });
  } catch (error) {
    logger.error(
      `Automation send failed for session ${session.id}: ${error instanceof Error ? error.message : String(error)}`,
    );
    await prismaRepository.automationSession.update({ where: { id: session.id }, data: { status: 'failed' } });
  }
  return true;
}
