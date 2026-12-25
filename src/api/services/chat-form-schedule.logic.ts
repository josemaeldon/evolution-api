export type ChatFormRecurrence = 'once' | 'daily' | 'weekly' | 'monthly';

export function chatFormDateFilterForRun(
  fields: { id: string; label: string; type: string }[],
  runAt: Date,
  timeZone = 'America/Belem',
): Record<string, string> {
  const dateFields = fields.filter((field) => field.label.trim().toLocaleLowerCase('pt-BR') === 'data');
  if (!dateFields.length) return {};
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(runAt);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const value = `${values.day}/${values.month}/${values.year}`;
  return Object.fromEntries(dateFields.map(({ id }) => [id, value]));
}

export function chatFormPdfOptionsForRun(
  fields: { id: string; label: string; type: string }[],
  options: { fieldIds: string[]; filters: { section?: string; answers: Record<string, string | boolean> } },
  recurrence: ChatFormRecurrence,
  runAt: Date,
  timeZone = 'America/Belem',
) {
  if (recurrence !== 'daily') return options;
  return {
    ...options,
    filters: {
      ...options.filters,
      answers: { ...options.filters.answers, ...chatFormDateFilterForRun(fields, runAt, timeZone) },
    },
  };
}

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
