export type ChatFormRecurrence = 'once' | 'daily' | 'weekly' | 'monthly';

export function nextChatFormRunAt(
  previous: Date,
  recurrence: ChatFormRecurrence,
  now: Date,
  anchorDay = previous.getUTCDate(),
): Date | null {
  if (recurrence === 'once') return null;
  if (recurrence === 'daily' || recurrence === 'weekly') {
    const interval = (recurrence === 'daily' ? 1 : 7) * 24 * 60 * 60_000;
    const steps = Math.max(1, Math.floor((now.getTime() - previous.getTime()) / interval) + 1);
    return new Date(previous.getTime() + steps * interval);
  }
  let year = previous.getUTCFullYear();
  let month = previous.getUTCMonth();
  let candidate: Date;
  do {
    month += 1;
    if (month > 11) {
      month = 0;
      year += 1;
    }
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    candidate = new Date(
      Date.UTC(
        year,
        month,
        Math.min(anchorDay, lastDay),
        previous.getUTCHours(),
        previous.getUTCMinutes(),
        previous.getUTCSeconds(),
      ),
    );
  } while (candidate <= now);
  return candidate;
}
