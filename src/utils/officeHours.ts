export type OfficePeriod = { start: string; end: string };
export type OfficeDay = { day: number; periods: OfficePeriod[] };

export function isDirectContactJid(jid: string) {
  return /@(?:s\.whatsapp\.net|lid)$/.test(jid);
}

export const officeMinutes = (time: string) => {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return -1;
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
};

export function isInsideOfficeHours(schedule: OfficeDay[], timezone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const value = (type: string) => parts.find((part) => part.type === type)?.value || '';
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(value('weekday'));
  const current = Number(value('hour')) * 60 + Number(value('minute'));
  return schedule.some(
    (entry) =>
      entry.day === day &&
      entry.periods.some((period) => current >= officeMinutes(period.start) && current < officeMinutes(period.end)),
  );
}
