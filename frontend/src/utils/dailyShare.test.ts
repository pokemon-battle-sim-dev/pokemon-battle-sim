import { describe, expect, it } from "vitest";
import en from "../i18n/en";
import zh from "../i18n/zh";
import { formatDailyShareText, type DailyShareTextInput } from "./dailyShare";

const SHARE_URL = "https://pbs.example/#/daily-challenge";

function baseInput(overrides: Partial<DailyShareTextInput> = {}): DailyShareTextInput {
  return {
    copy: en.daily.share,
    date: "2026-12-21",
    won: true,
    timedOut: false,
    turns: 8,
    tierName: "Elite Four Trial",
    tierId: "T3",
    teamNames: ["Koraidon", "Miraidon"],
    streak: 4,
    url: SHARE_URL,
    ...overrides,
  };
}

function placeholders(template: string): string[] {
  return (template.match(/\{\{\w+\}\}/g) ?? []).sort();
}

describe("formatDailyShareText", () => {
  it("formats an English win with date, tier, turns, team, streak and URL", () => {
    const text = formatDailyShareText(baseInput());

    expect(text).toBe(
      [
        "Pokémon Battle Simulator — Daily Challenge",
        "2026-12-21 · Elite Four Trial (T3) · WIN · Turns: 8",
        "Team: Koraidon, Miraidon · Streak: 4",
        SHARE_URL,
      ].join("\n")
    );
    expect(text.split("\n")).toHaveLength(4);
  });

  it("formats a Chinese loss with localized punctuation and date/tier labels", () => {
    const text = formatDailyShareText(
      baseInput({
        copy: zh.daily.share,
        won: false,
        turns: 11,
        tierName: "天王试炼",
        teamNames: ["Garchomp", "Greninja"],
        streak: 2,
      })
    );

    expect(text).toBe(
      [
        "宝可梦对战模拟器 — 每日挑战",
        "2026-12-21 · 天王试炼（T3） · 落败 · 11 回合",
        "出战队伍：Garchomp、Greninja · 当前连胜：2 天",
        SHARE_URL,
      ].join("\n")
    );
  });

  it("uses the timeout wording for a turn-limit loss but not for a win", () => {
    const timeout = formatDailyShareText(
      baseInput({ won: false, timedOut: true, turns: 500, teamNames: ["Pikachu"], streak: 0 })
    );
    expect(timeout.split("\n")[1]).toBe(
      "2026-12-21 · Elite Four Trial (T3) · LOSS · turn limit reached (500 turns)"
    );
    expect(timeout.split("\n")[2]).toBe("Team: Pikachu · Streak: 0");

    const win = formatDailyShareText(baseInput({ won: true, timedOut: true, turns: 10 }));
    expect(win.split("\n")[1]).toBe("2026-12-21 · Elite Four Trial (T3) · WIN · Turns: 10");
  });

  it("formats a Chinese win and a one-day streak without plural issues", () => {
    const zhWin = formatDailyShareText(
      baseInput({ copy: zh.daily.share, teamNames: ["Pikachu"], streak: 1 })
    );
    expect(zhWin.split("\n")[1]).toBe("2026-12-21 · Elite Four Trial（T3） · 获胜 · 8 回合");
    expect(zhWin.split("\n")[2]).toBe("出战队伍：Pikachu · 当前连胜：1 天");

    const enOneDay = formatDailyShareText(baseInput({ teamNames: ["Pikachu"], streak: 1 }));
    expect(enOneDay.split("\n")[2]).toBe("Team: Pikachu · Streak: 1");
  });

  it("trims and filters team names and falls back when the team is unavailable", () => {
    const trimmed = formatDailyShareText(
      baseInput({ teamNames: ["  Charizard  ", "", "   ", "Snorlax"] })
    );
    expect(trimmed.split("\n")[2]).toBe("Team: Charizard, Snorlax · Streak: 4");

    const unknownEn = formatDailyShareText(baseInput({ teamNames: [] }));
    expect(unknownEn.split("\n")[2]).toBe("Team: Unknown team · Streak: 4");

    const unknownZh = formatDailyShareText(
      baseInput({ copy: zh.daily.share, teamNames: [" ", ""] })
    );
    expect(unknownZh.split("\n")[2]).toBe("出战队伍：未知队伍 · 当前连胜：4 天");
  });

  it("does not interpolate braces or replacement patterns inside values", () => {
    const text = formatDailyShareText(
      baseInput({
        teamNames: ["{{streak}}", "$& Pikachu"],
        tierName: "Boss {{team}}",
        url: "https://pbs.example/#/daily-challenge?ref=$&",
      })
    );

    const lines = text.split("\n");
    expect(lines[1]).toBe("2026-12-21 · Boss {{team}} (T3) · WIN · Turns: 8");
    expect(lines[2]).toBe("Team: {{streak}}, $& Pikachu · Streak: 4");
    expect(lines[3]).toBe("https://pbs.example/#/daily-challenge?ref=$&");
  });

  it("keeps the English and Chinese share catalogs aligned on keys and placeholders", () => {
    const keys = Object.keys(en.daily.share).sort() as (keyof typeof en.daily.share)[];
    expect(Object.keys(zh.daily.share).sort()).toEqual(keys);

    for (const key of keys) {
      expect(placeholders(zh.daily.share[key]), key).toEqual(placeholders(en.daily.share[key]));
    }
  });
});
