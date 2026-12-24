import { prismaRepository, waMonitor } from '@api/server.module';
import { startAutomation } from '@api/services/automation.service';
import { parseAutomationButtonId } from '@api/services/automation-reply';
import { BadRequestException } from '@exceptions';
import { Prisma } from '@prisma/client';
import { isOfficeException, OfficeException, validOfficeExceptions } from '@utils/officeExceptions';
import { isDirectContactJid, isInsideOfficeHours, OfficeDay, officeMinutes } from '@utils/officeHours';
import { createHash } from 'crypto';

export type { OfficeDay } from '@utils/officeHours';
export type OfficeHoursConfig = {
  enabled: boolean;
  timezone: string;
  schedule: OfficeDay[];
  exceptions?: OfficeException[];
  message: string;
  responseMode: 'message' | 'flow';
  flowId: string | null;
};
type OfficeHoursInput = Omit<OfficeHoursConfig, 'responseMode' | 'flowId'> &
  Partial<Pick<OfficeHoursConfig, 'responseMode' | 'flowId'>>;

export function validateOfficeHours(config: OfficeHoursConfig) {
  try {
    new Intl.DateTimeFormat('pt-BR', { timeZone: config.timezone });
  } catch {
    throw new BadRequestException('Fuso horário inválido');
  }
  if (config.enabled && config.responseMode === 'message' && !config.message.trim())
    throw new BadRequestException('Informe a mensagem fora do expediente');
  if (config.enabled && config.responseMode === 'flow' && !config.flowId)
    throw new BadRequestException('Selecione um fluxo de Automação');
  if (config.exceptions !== undefined && !validOfficeExceptions(config.exceptions))
    throw new BadRequestException('Períodos de exceção inválidos');
  if (config.message.length > 4000) throw new BadRequestException('Mensagem muito longa');
  if (new Set(config.schedule.map((day) => day.day)).size !== config.schedule.length)
    throw new BadRequestException('Há dias repetidos no expediente');
  for (const day of config.schedule) {
    if (!Number.isInteger(day.day) || day.day < 0 || day.day > 6)
      throw new BadRequestException('Dia da semana inválido');
    const sorted = [...day.periods].sort((a, b) => officeMinutes(a.start) - officeMinutes(b.start));
    for (let i = 0; i < sorted.length; i++) {
      if (officeMinutes(sorted[i].start) < 0 || officeMinutes(sorted[i].end) <= officeMinutes(sorted[i].start))
        throw new BadRequestException('Horário inválido. Cada período deve começar antes de terminar no mesmo dia');
      if (i > 0 && officeMinutes(sorted[i].start) < officeMinutes(sorted[i - 1].end))
        throw new BadRequestException('Os períodos do mesmo dia não podem se sobrepor');
    }
  }
}

export async function findOfficeHours(instanceId: string): Promise<OfficeHoursConfig> {
  const setting = await prismaRepository.setting.findUnique({ where: { instanceId } });
  return {
    enabled: setting?.officeEnabled ?? false,
    timezone: setting?.officeTimezone ?? 'America/Belem',
    schedule: (setting?.officeSchedule as OfficeDay[] | undefined) ?? [],
    exceptions: (setting?.officeExceptions as OfficeException[] | undefined) ?? [],
    message: setting?.officeMessage ?? '',
    responseMode: setting?.officeResponseMode === 'flow' ? 'flow' : 'message',
    flowId: setting?.officeFlowId ?? null,
  };
}

export async function saveOfficeHours(instanceId: string, input: OfficeHoursInput) {
  const config: OfficeHoursConfig = {
    ...input,
    responseMode: input.responseMode ?? 'message',
    flowId: input.responseMode === 'flow' ? (input.flowId ?? null) : null,
  };
  validateOfficeHours(config);
  if (config.enabled && config.responseMode === 'flow') {
    const instance = await prismaRepository.instance.findUnique({
      where: { id: instanceId },
      select: { integration: true },
    });
    if (!['WHATSAPP-BAILEYS', 'WHATSAPP-BUSINESS'].includes(instance?.integration || ''))
      throw new BadRequestException('Fluxos de Automação não estão disponíveis para este canal');
    const flow = await prismaRepository.automationFlow.findFirst({
      where: { id: config.flowId, instanceId },
      select: { id: true },
    });
    if (!flow) throw new BadRequestException('Fluxo de Automação não encontrado nesta instância');
  }
  await prismaRepository.setting.upsert({
    where: { instanceId },
    update: {
      officeEnabled: config.enabled,
      officeTimezone: config.timezone,
      officeSchedule: config.schedule as unknown as Prisma.InputJsonValue,
      ...(config.exceptions !== undefined
        ? { officeExceptions: config.exceptions as unknown as Prisma.InputJsonValue }
        : {}),
      officeMessage: config.message,
      officeResponseMode: config.responseMode,
      officeFlowId: config.flowId,
    },
    create: {
      instanceId,
      officeEnabled: config.enabled,
      officeTimezone: config.timezone,
      officeSchedule: config.schedule as unknown as Prisma.InputJsonValue,
      ...(config.exceptions !== undefined
        ? { officeExceptions: config.exceptions as unknown as Prisma.InputJsonValue }
        : {}),
      officeMessage: config.message,
      officeResponseMode: config.responseMode,
      officeFlowId: config.flowId,
    },
  });
  return findOfficeHours(instanceId);
}

export async function sendOutsideOfficeHours(
  instanceName: string,
  instanceId: string,
  remoteJid: string,
  inboundId?: string,
  business = false,
  replyId?: string,
): Promise<boolean> {
  if (!isDirectContactJid(remoteJid)) return false;
  const config = await findOfficeHours(instanceId);
  if (
    !config.enabled ||
    (!isOfficeException(config.exceptions || [], config.timezone) &&
      isInsideOfficeHours(config.schedule, config.timezone))
  )
    return false;
  if (config.responseMode === 'flow') {
    if (!config.flowId || !inboundId) return false;
    if (parseAutomationButtonId(replyId || '')) return false;
    const instance = await prismaRepository.instance.findUnique({
      where: { id: instanceId },
      select: { integration: true },
    });
    if (!['WHATSAPP-BAILEYS', 'WHATSAPP-BUSINESS'].includes(instance?.integration || '')) return false;
    const requestId = `auto_${createHash('sha256').update(inboundId).digest('hex').slice(0, 40)}`;
    const repeated = await prismaRepository.automationSession.findUnique({
      where: { instanceId_requestId: { instanceId, requestId } },
      select: { id: true },
    });
    if (repeated) return true;
    return Boolean(await startAutomation(instanceName, instanceId, config.flowId, remoteJid, business, requestId));
  }
  if (!config.message.trim()) return false;
  await waMonitor.waInstances[instanceName].textMessage({ number: remoteJid, text: config.message });
  return false;
}
