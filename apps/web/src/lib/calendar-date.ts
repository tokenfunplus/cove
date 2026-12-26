export function validDate(value: string) {
  const d = new Date(value);
  return !value.startsWith("0000") && /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(+d) && d.toISOString().slice(0, 10) === value;
}
