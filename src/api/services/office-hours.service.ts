import { prismaRepository, waMonitor } from '@api/server.module';
import { BadRequestException } from '@exceptions';
import { Prisma } from '@prisma/client';
import { isDirectContactJid, isInsideOfficeHours, OfficeDay, officeMinutes } from '@utils/officeHours';

export type { OfficeDay } from '@utils/officeHours';
export type OfficeHoursConfig = {
  enabled: boolean;
  timezone: string;
  schedule: OfficeDay[];
  message: string;
};

export function validateOfficeHours(config: OfficeHoursConfig) {
  try {
    new Intl.DateTimeFormat('pt-BR', { timeZone: config.timezone });
  } catch {
    throw new BadRequestException('Fuso horário inválido');
  }
  if (config.enabled && !config.message.trim()) throw new BadRequestException('Informe a mensagem fora do expediente');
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
    message: setting?.officeMessage ?? '',
  };
}

export async function saveOfficeHours(instanceId: string, config: OfficeHoursConfig) {
  validateOfficeHours(config);
  await prismaRepository.setting.upsert({
    where: { instanceId },
    update: {
      officeEnabled: config.enabled,
      officeTimezone: config.timezone,
      officeSchedule: config.schedule as unknown as Prisma.InputJsonValue,
      officeMessage: config.message,
    },
    create: {
      instanceId,
      officeEnabled: config.enabled,
      officeTimezone: config.timezone,
      officeSchedule: config.schedule as unknown as Prisma.InputJsonValue,
      officeMessage: config.message,
    },
  });
  return config;
}

export async function sendOutsideOfficeHours(instanceName: string, instanceId: string, remoteJid: string) {
  if (!isDirectContactJid(remoteJid)) return;
  const config = await findOfficeHours(instanceId);
  if (!config.enabled || !config.message.trim() || isInsideOfficeHours(config.schedule, config.timezone)) return;
  await waMonitor.waInstances[instanceName].textMessage({ number: remoteJid, text: config.message });
}
