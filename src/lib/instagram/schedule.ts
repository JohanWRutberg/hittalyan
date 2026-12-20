import type { Market } from "@/lib/markets";

/**
 * När Instagraminläggen går ut. Stockholm två gånger om dagen, övriga köer en
 * dag i veckan var, så att flödet inte bara blir Stockholm men heller inte
 * glesnar ut i köer med få fina lägenheter.
 *
 * Tiderna är svensk tid, även sommartid. Servern kör i UTC.
 */
export const SCHEDULE: { market: Market; days: Weekday[]; hours: number[] }[] = [
  { market: "stockholm", days: [0, 1, 2, 3, 4, 5, 6], hours: [9, 18] },
  { market: "vast", days: [1], hours: [19] },
  { market: "syd", days: [3], hours: [19] },
  { market: "uppsala", days: [5], hours: [19] },
  { market: "homeq", days: [0], hours: [19] },
];

/** 0 = söndag … 6 = lördag, som `Date.getDay()`. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** Förslagen mailas från den här timmen. Före den skapas inga platser. */
export const PROPOSAL_HOUR = 7;

/**
 * En plats som inte hunnit skapas före sin tid skapas ändå inom den här
 * marginalen. GitHubs schema kommer ofta sent, och en plats kl. 9 ska inte
 * försvinna för att förslagen skapades 09.05. Senare än så hoppas den över:
 * ett inlägg kl. 15 som skulle gått kl. 9 hade bara överraskat.
 */
export const LATE_CREATE_MS = 60 * 60_000;

/**
 * Hur sent en plats får publiceras. Missade cron hela kvällen läggs inlägget
 * undan i stället för att gå ut mitt i natten.
 */
export const LATE_PUBLISH_MS = 6 * 60 * 60_000;

/** Antal alternativ per inlägg. Det första publiceras om ägaren inte väljer. */
export const OPTIONS_PER_POST = 5;

const WEEKDAY: Record<string, Weekday> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Datum, timme, minut och veckodag i Sverige. */
export function stockholmClock(d: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Stockholm",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(d);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    day: `${part("year")}-${part("month")}-${part("day")}`,
    hour: Number(part("hour")),
    minute: Number(part("minute")),
    weekday: WEEKDAY[part("weekday")] ?? 0,
  };
}

/**
 * Tidpunkten för en hel timme svensk tid en viss dag. Sverige ligger en eller två
 * timmar före UTC; den som ger rätt klockslag tillbaka är den som gäller.
 */
export function stockholmTime(day: string, hour: number): Date {
  const [y, m, d] = day.split("-").map(Number);
  for (const offset of [1, 2]) {
    const t = new Date(Date.UTC(y, m - 1, d, hour - offset));
    const c = stockholmClock(t);
    if (c.day === day && c.hour === hour) return t;
  }
  // Timmen finns inte (sommartidens hopp kl. 2). Ingen plats ligger där.
  return new Date(Date.UTC(y, m - 1, d, hour - 1));
}

export interface Slot {
  market: Market;
  /** När inlägget publiceras om ingen gör något. */
  at: Date;
}

/** Dagens platser i tidsordning, för den svenska dag `now` ligger i. */
export function slotsOn(now: Date): Slot[] {
  const { day, weekday } = stockholmClock(now);
  return SCHEDULE.filter((s) => s.days.includes(weekday))
    .flatMap((s) => s.hours.map((h) => ({ market: s.market, at: stockholmTime(day, h) })))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** "09.00", för mail och granskningssidan. */
export function slotLabel(at: Date): string {
  const { hour, minute } = stockholmClock(at);
  return `${String(hour).padStart(2, "0")}.${String(minute).padStart(2, "0")}`;
}

/** "i dag kl. 09.00" eller "sön 21 dec kl. 19.00". */
export function slotWhen(at: Date, now = new Date()): string {
  if (stockholmClock(at).day === stockholmClock(now).day) return `i dag kl. ${slotLabel(at)}`;
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", weekday: "short", day: "numeric", month: "short" }).format(at);
  return `${date} kl. ${slotLabel(at)}`;
}

/** Bannern på första bilden och rubriken i mailet. */
export const MARKET_LABEL: Record<Market, string> = {
  stockholm: "Stockholm",
  vast: "Bo Väst",
  syd: "Bo Syd",
  uppsala: "Uppsala",
  homeq: "HomeQ",
};
