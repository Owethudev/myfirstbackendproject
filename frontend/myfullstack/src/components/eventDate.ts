export function dateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function parseEventDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && dateKey(date) === value && date.getUTCFullYear() > 0
    ? date : null;
}
