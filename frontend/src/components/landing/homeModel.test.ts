import { describe, expect, it } from "vitest";
import {
  buildWeekActivity,
  getDailyStreak,
  getGreetingKey,
  getSeasonPhase,
  localDateKey,
  startOfWeek,
  weekEnd,
} from "./homeModel";

const at = (day: number, hour = 12, month = 11, year = 2026) => new Date(year, month, day, hour, 0, 0, 0);

describe("homeModel greetings", () => {
  it("changes greeting at the documented local-hour boundaries", () => {
    expect(getGreetingKey(at(22, 0))).toBe("late");
    expect(getGreetingKey(at(22, 4))).toBe("late");
    expect(getGreetingKey(at(22, 5))).toBe("morning");
    expect(getGreetingKey(at(22, 11))).toBe("morning");
    expect(getGreetingKey(at(22, 12))).toBe("afternoon");
    expect(getGreetingKey(at(22, 16))).toBe("afternoon");
    expect(getGreetingKey(at(22, 17))).toBe("evening");
    expect(getGreetingKey(at(22, 23))).toBe("evening");
  });
});

describe("homeModel season window", () => {
  it("treats December and January 1-15 as year-in-review time", () => {
    expect(getSeasonPhase(at(1, 12, 11, 2026))).toBe("wrapped");
    expect(getSeasonPhase(at(31, 12, 11, 2026))).toBe("wrapped");
    expect(getSeasonPhase(at(1, 12, 0, 2027))).toBe("wrapped");
    expect(getSeasonPhase(at(15, 12, 0, 2027))).toBe("wrapped");
  });

  it("returns to season mode after January 15", () => {
    expect(getSeasonPhase(at(16, 12, 0, 2027))).toBe("season");
    expect(getSeasonPhase(at(22, 12, 0, 2027))).toBe("season");
    expect(getSeasonPhase(at(10, 12, 6, 2026))).toBe("season");
  });
});

describe("homeModel week strip", () => {
  it("finds the local Monday and Sunday for a midweek date", () => {
    const now = at(22, 18);
    expect(startOfWeek(now).getDay()).toBe(1);
    expect(startOfWeek(now).getDate()).toBe(21);
    expect(weekEnd(startOfWeek(now)).getDate()).toBe(27);
  });

  it("builds Monday-Sunday with today and future days marked", () => {
    const week = buildWeekActivity([], at(22, 18));
    expect(week.days.map((day) => day.weekdayIndex)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(week.days.map((day) => day.dateNumber)).toEqual([21, 22, 23, 24, 25, 26, 27]);
    expect(week.days[1]).toMatchObject({ isToday: true, isFuture: false, active: false });
    expect(week.days.slice(0, 2).every((day) => !day.isFuture)).toBe(true);
    expect(week.days.slice(2).every((day) => day.isFuture)).toBe(true);
    expect(week.streak).toBe(0);
    expect(week.activeThisWeek).toBe(0);
  });

  it("also builds a Monday-first week when today is Sunday", () => {
    const week = buildWeekActivity([], at(27, 18));
    expect(week.days.map((day) => day.dateNumber)).toEqual([21, 22, 23, 24, 25, 26, 27]);
    expect(week.days[6]).toMatchObject({ isToday: true, isFuture: false });
  });

  it("marks only days with real recorded battles in the current week", () => {
    const week = buildWeekActivity([at(21).getTime(), at(22).getTime()], at(22, 18));
    expect(week.days.filter((day) => day.active).map((day) => day.dateNumber)).toEqual([21, 22]);
    expect(week.activeThisWeek).toBe(2);
  });

  it("ignores timestamps from the future and invalid values", () => {
    const week = buildWeekActivity(
      [at(21).getTime(), at(23).getTime(), Number.NaN, Number.POSITIVE_INFINITY],
      at(22, 18),
    );
    expect(week.days.filter((day) => day.active).map((day) => day.dateNumber)).toEqual([21]);
    expect(week.activeThisWeek).toBe(1);
  });
});

describe("homeModel streak", () => {
  it("counts consecutive battle days ending today", () => {
    const now = at(22, 18);
    const stamps = [at(20).getTime(), at(21).getTime(), at(22, 9).getTime()];
    expect(getDailyStreak(stamps, now)).toBe(3);
  });

  it("keeps a streak alive through a still-open today", () => {
    const now = at(22, 18);
    const stamps = [at(20).getTime(), at(21).getTime()];
    expect(getDailyStreak(stamps, now)).toBe(2);
  });

  it("breaks the streak when a day was missed", () => {
    const now = at(22, 18);
    const stamps = [at(19).getTime(), at(20).getTime(), at(22, 9).getTime()];
    expect(getDailyStreak(stamps, now)).toBe(1);
    expect(getDailyStreak([at(19).getTime(), at(20).getTime()], now)).toBe(0);
  });

  it("does not double-count several battles on the same local day", () => {
    const now = at(22, 18);
    const stamps = [at(21, 8).getTime(), at(21, 20).getTime(), at(22, 1).getTime()];
    expect(getDailyStreak(stamps, now)).toBe(2);
  });
});

describe("homeModel local date keys", () => {
  it("zero-pads month and day in local time", () => {
    expect(localDateKey(new Date(2027, 0, 5, 23, 59))).toBe("2027-01-05");
  });
});
