const copenhagenDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Copenhagen" });
const danishDay = new Intl.DateTimeFormat("da-DK", {
  weekday: "long", day: "numeric", month: "long", timeZone: "UTC"
});

export function plannerDays(now = new Date()) {
  const localDate = copenhagenDate.format(now);
  const firstDay = new Date(`${localDate}T00:00:00Z`);
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(firstDay.getTime() + index * 86_400_000);
    return { date: day.toISOString().slice(0, 10), label: danishDay.format(day) };
  });
}
