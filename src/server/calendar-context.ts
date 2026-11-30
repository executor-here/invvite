const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

const WEEKDAY_LOOKUP: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const MONTH_LOOKUP: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

function toIsoDate(date: Date): string {
  const y = String(date.getUTCFullYear()).padStart(4, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseIsoUtc(iso: string): Date | null {
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return makeValidUtcDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function formatFullDate(date: Date): string {
  const wd = WEEKDAYS[date.getUTCDay()];
  const mon = MONTHS[date.getUTCMonth()];
  const day = date.getUTCDate();
  const year = date.getUTCFullYear();
  return `${wd}, ${mon} ${day}, ${year}`;
}

function formatShortDate(date: Date): string {
  const wd = WEEKDAYS[date.getUTCDay()].slice(0, 3);
  const mon = MONTHS[date.getUTCMonth()].slice(0, 3);
  return `${wd} ${mon} ${date.getUTCDate()}`;
}

function makeValidUtcDate(year: number, monthIndex: number, day: number): Date | null {
  if (monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31 || year < 1900 || year > 2100) {
    return null;
  }
  const d = new Date(Date.UTC(year, monthIndex, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== monthIndex ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return d;
}

function resolveUpcomingYear(monthIndex: number, day: number, todayUtc: Date): Date | null {
  const currentYear = todayUtc.getUTCFullYear();
  const thisYearDate = makeValidUtcDate(currentYear, monthIndex, day);
  if (thisYearDate && thisYearDate.getTime() >= todayUtc.getTime() - 24 * 60 * 60 * 1000) {
    return thisYearDate;
  }
  return makeValidUtcDate(currentYear + 1, monthIndex, day);
}

function addDaysUtc(baseUtc: Date, days: number): Date {
  return new Date(baseUtc.getTime() + days * 24 * 60 * 60 * 1000);
}

interface ResolvedDateEntry {
  raw: string;
  iso: string;
  date: Date;
}

function resolveDateEntries(text: string, today: Date = new Date()): ResolvedDateEntry[] {
  if (!text.trim()) return [];

  const todayUtc = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
  );
  const resolved = new Map<string, ResolvedDateEntry>();

  const record = (raw: string, d: Date | null) => {
    if (!d) return;
    const iso = toIsoDate(d);
    if (!resolved.has(iso)) {
      resolved.set(iso, { raw: raw.trim(), iso, date: d });
    }
  };

  // 1. ISO dates: 2026-11-28
  for (const match of text.matchAll(/\b(20\d{2})-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])\b/g)) {
    const year = Number(match[1]);
    const monthIndex = Number(match[2]) - 1;
    const day = Number(match[3]);
    record(match[0], makeValidUtcDate(year, monthIndex, day));
  }

  // 2. "Month Day[, Year]" e.g. "Oct 17", "November 28, 2026", "Nov 12th"
  const monthDayRe =
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?\b/gi;
  for (const match of text.matchAll(monthDayRe)) {
    const monthIndex = MONTH_LOOKUP[match[1].toLowerCase()];
    const day = Number(match[2]);
    const explicitYear = match[3] ? Number(match[3]) : null;
    if (monthIndex === undefined) continue;
    const d = explicitYear
      ? makeValidUtcDate(explicitYear, monthIndex, day)
      : resolveUpcomingYear(monthIndex, day, todayUtc);
    record(match[0], d);
  }

  // 3. "Day Month [Year]" e.g. "17 Oct", "28 November 2026"
  const dayMonthRe =
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?(?:,?\s+(20\d{2}))?\b/gi;
  for (const match of text.matchAll(dayMonthRe)) {
    const day = Number(match[1]);
    const monthIndex = MONTH_LOOKUP[match[2].toLowerCase()];
    const explicitYear = match[3] ? Number(match[3]) : null;
    if (monthIndex === undefined) continue;
    const d = explicitYear
      ? makeValidUtcDate(explicitYear, monthIndex, day)
      : resolveUpcomingYear(monthIndex, day, todayUtc);
    record(match[0], d);
  }

  // 4. Relative weekday phrases: "this Saturday", "this coming Friday", "next Thursday"
  const relativeWeekdayRe =
    /\b(this(?:\s+coming)?|next)\s+(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)\b/gi;
  const todayDow = todayUtc.getUTCDay();
  for (const match of text.matchAll(relativeWeekdayRe)) {
    const qualifier = match[1].toLowerCase();
    const targetDow = WEEKDAY_LOOKUP[match[2].toLowerCase()];
    if (targetDow === undefined) continue;

    let delta = (targetDow - todayDow + 7) % 7;
    if (qualifier.startsWith('next')) {
      // ISO-week intuition: if targetDow is later in the same week, "next <Day>" is next week (+7);
      // if targetDow is today, +7; if targetDow already passed this week, delta is already next week.
      if (delta === 0) {
        delta = 7;
      } else if (targetDow > todayDow && todayDow !== 0) {
        delta += 7;
      }
    } else if (qualifier.includes('coming') && delta === 0) {
      delta = 7;
    }
    record(match[0], addDaysUtc(todayUtc, delta));
  }

  // 5. Simple relative keywords: "tomorrow"
  for (const match of text.matchAll(/\btomorrow\b/gi)) {
    record(match[0], addDaysUtc(todayUtc, 1));
  }

  return Array.from(resolved.values()).slice(0, 6);
}

/**
 * Resolves explicit and relative dates mentioned in a brief to ISO YYYY-MM-DD strings (UTC).
 */
export function resolveDatesInBrief(brief: string, today: Date = new Date()): string[] {
  return resolveDateEntries(brief, today).map((entry) => entry.iso);
}

/**
 * Formats an ISO YYYY-MM-DD date as "<Weekday>, <Month> <day>" in UTC.
 */
export function formatDateLine(iso: string): string {
  const date = parseIsoUtc(iso);
  if (!date) return iso;
  const wd = WEEKDAYS[date.getUTCDay()];
  const mon = MONTHS[date.getUTCMonth()];
  const day = date.getUTCDate();
  return `${wd}, ${mon} ${day}`;
}

/**
 * Deterministic calendar reconciliation for onImageText.dateLine:
 * 1) If exactly 1 date resolves from the brief, replace dateLine with formatDateLine(iso).
 * 2) Otherwise, if the LLM dateLine itself contains a weekday + date that disagrees with
 *    the real calendar, overwrite the weekday in place.
 * 3) If no date resolves, keep the LLM value.
 */
export function reconcileDateLine(
  llmDateLine: string,
  briefTexts: string[],
  today: Date = new Date(),
): string {
  const combinedBrief = briefTexts.filter(Boolean).join('\n');
  const briefDates = resolveDatesInBrief(combinedBrief, today);
  if (briefDates.length === 1) {
    return formatDateLine(briefDates[0]);
  }

  const trimmed = llmDateLine.trim();
  if (!trimmed) return trimmed;

  const lineDates = resolveDatesInBrief(trimmed, today);
  if (lineDates.length === 1) {
    const realDate = parseIsoUtc(lineDates[0]);
    if (realDate) {
      const realWeekday = WEEKDAYS[realDate.getUTCDay()];
      const weekdayRe =
        /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues|tue|wed|thurs|thur|thu|fri|sat)\b/i;
      const existingMatch = trimmed.match(weekdayRe);
      if (existingMatch) {
        const matchedDow = WEEKDAY_LOOKUP[existingMatch[1].toLowerCase()];
        if (matchedDow !== undefined && matchedDow !== realDate.getUTCDay()) {
          const replacement = existingMatch[1].length <= 4 ? realWeekday.slice(0, 3) : realWeekday;
          return trimmed.replace(weekdayRe, replacement).slice(0, 40);
        }
      }
    }
  }

  return trimmed.slice(0, 40);
}

export function extractMentionedDates(texts: string[], now: Date = new Date()): string[] {
  const combined = texts.filter(Boolean).join(' \n ');
  return resolveDateEntries(combined, now).map(
    (entry) => `"${entry.raw}" -> ${formatFullDate(entry.date)}`,
  );
}

export function buildCalendarContextBlock(userTexts: string[], now: Date = new Date()): string {
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const upcoming: string[] = [];
  for (let offset = 0; offset < 28; offset += 1) {
    const d = new Date(todayUtc.getTime() + offset * 24 * 60 * 60 * 1000);
    upcoming.push(formatShortDate(d));
  }

  const mentioned = extractMentionedDates(userTexts, now);
  const lines = [
    'SYSTEM CALENDAR REFERENCE (authoritative — use these exact weekdays; never compute weekdays yourself):',
    `- Today: ${formatFullDate(todayUtc)}`,
    `- Next 28 days: ${upcoming.join(', ')}`,
  ];

  if (mentioned.length > 0) {
    lines.push(`- Resolved dates mentioned in brief: ${mentioned.join(' | ')}`);
  }

  return lines.join('\n');
}
