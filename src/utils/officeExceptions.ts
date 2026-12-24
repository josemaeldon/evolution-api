export type OfficeException = { from: string; to: string; label: string };
function validCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function validOfficeExceptions(value: unknown): value is OfficeException[] {
  return (
    Array.isArray(value) &&
    value.length <= 100 &&
    value.every(
      (item) =>
        item &&
        validCalendarDate(item.from) &&
        validCalendarDate(item.to) &&
        item.from <= item.to &&
        typeof item.label === 'string' &&
        item.label.length <= 100,
    )
  );
}
export function isOfficeException(exceptions: OfficeException[], timezone: string, now = new Date()): boolean {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  const date = `${get('year')}-${get('month')}-${get('day')}`;
  return exceptions.some((e) => e.from <= date && date <= e.to);
}
