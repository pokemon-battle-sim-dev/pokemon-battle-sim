/**
 * Pure time helpers for the Home dashboard.
 *
 * Everything here works on timestamps and a caller-supplied `now`, so the
 * streak dots and greeting can be unit-tested without freezing the clock.
 */

export type GreetingKey = "late" | "morning" | "afternoon" | "evening";
export type SeasonPhase = "wrapped" | "season";

export interface WeekDayView {
  /** Local date key, stable for React and labels: YYYY-MM-DD. */
  key: string;
  /** 0 = Monday … 6 = Sunday. */
  weekdayIndex: number;
  dateNumber: number;
  isToday: boolean;
  isFuture: boolean;
  active: boolean;
}

export interface WeekActivity {
  days: WeekDayView[];
  /** Consecutive active days ending today (or yesterday when today is still open). */
  streak: number;
  activeThisWeek: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function pad(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local midnight on the Monday of the week containing `now`. */
export function startOfWeek(now: Date): Date {
  const today = startOfDay(now);
  const mondayOffset = (today.getDay() + 6) % 7;
  const monday = new Date(today);
  monday.setDate(today.getDate() - mondayOffset);
  return monday;
}

export function getGreetingKey(now: Date): GreetingKey {
  const hour = now.getHours();
  if (hour < 5) return "late";
  if (hour < 12) return "morning";
  if (hour < 17) return "afternoon";
  return "evening";
}

/** December 1 → January 15 is the year-in-review window, mirroring Wrapped. */
export function getSeasonPhase(now: Date): SeasonPhase {
  const month = now.getMonth();
  const date = now.getDate();
  if (month === 11 || (month === 0 && date <= 15)) return "wrapped";
  return "season";
}

function activeDateSet(timestamps: readonly number[], now: Date): Set<string> {
  const nowMs = now.getTime();
  const set = new Set<string>();
  for (const timestamp of timestamps) {
    if (!Number.isFinite(timestamp) || timestamp > nowMs) continue;
    set.add(localDateKey(new Date(timestamp)));
  }
  return set;
}

/** A trainer's real battle rhythm: active days from their recorded battles. */
export function getDailyStreak(timestamps: readonly number[], now: Date): number {
  const active = activeDateSet(timestamps, now);
  const cursor = startOfDay(now);
  // Today is still open, so a streak survives until the end of the day.
  if (!active.has(localDateKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (active.has(localDateKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

/**
 * Builds the Monday–Sunday strip plus the consecutive-day battle streak.
 * Only recorded battle days count; there is no check-in or invented activity.
 */
export function buildWeekActivity(timestamps: readonly number[], now: Date): WeekActivity {
  const active = activeDateSet(timestamps, now);
  const today = startOfDay(now);
  const monday = startOfWeek(now);
  const todayKey = localDateKey(today);
  const days: WeekDayView[] = [];

  for (let index = 0; index < 7; index += 1) {
    const date = new Date(monday);
    date.setDate(monday.getDate() + index);
    const key = localDateKey(date);
    days.push({
      key,
      weekdayIndex: index,
      dateNumber: date.getDate(),
      isToday: key === todayKey,
      isFuture: startOfDay(date).getTime() > today.getTime(),
      active: active.has(key),
    });
  }

  return {
    days,
    streak: getDailyStreak(timestamps, now),
    activeThisWeek: days.filter((day) => day.active).length,
  };
}

/** Used by tests to prove week boundaries without depending on locale formatting. */
export function weekEnd(startMonday: Date): Date {
  return new Date(startMonday.getTime() + 6 * DAY_MS);
}
