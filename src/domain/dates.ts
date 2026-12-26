export const TIME_ZONE = 'Pacific/Auckland';

/** Calendar date in New Zealand, as YYYY-MM-DD, whatever the server's clock is set to. */
export function todayInNz(now = new Date()): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-NZ', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function addDays(date: string, days: number): string {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

/** "25 December 2026" */
export function formatDate(date: string): string {
  return new Intl.DateTimeFormat('en-NZ', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${date}T00:00:00Z`));
}

/** Monday of the week a date falls in. */
export function weekStart(date: string): string {
  return addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));
}

/** "28 December to 3 January" */
export function formatWeek(monday: string): string {
  const day = (date: string) => new Intl.DateTimeFormat('en-NZ', { timeZone: 'UTC', day: 'numeric', month: 'long' }).format(new Date(`${date}T00:00:00Z`));
  return `${day(monday)} to ${day(addDays(monday, 6))}`;
}

/** "Monday 28 December" */
export function formatDay(date: string): string {
  return new Intl.DateTimeFormat('en-NZ', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${date}T00:00:00Z`)).replace(',', '');
}

/** Every date from one day to another, counting both. */
export function daysFrom(from: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addDays(from, i));
}
