import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import i18n from "../../i18n";
import type { AccountProfile } from "../../data/accountStore";
import { TRAINER_TITLES } from "../../utils/trainerProfile";
import { DayReceiptCard } from "./DayReceiptCard";
import { MasteryEvolutionCard } from "./MasteryEvolutionCard";
import { ProfileBannerCard } from "./ProfileBannerCard";

const now = new Date(2026, 11, 22, 15, 0, 0).getTime();
const morning = new Date(2026, 11, 22, 9, 0, 0).getTime();

afterEach(async () => {
  await i18n.changeLanguage("en");
});

const account: AccountProfile = {
  username: "tester",
  displayName: "Theme Tester",
  bio: "Strike first, strike clean.",
  avatarSpecies: "pikachu",
  bannerColor: "ocean",
  favoriteType: "electric",
  equippedTitle: "rookie",
  createdAt: now - 1000,
  savedPokemon: [],
  savedTeams: [],
  battleHistory: [
    {
      id: "b1",
      endedAt: morning,
      winner: "player",
      turnCount: 4,
      mode: "local",
      aiDifficulty: "normal",
      playerTeamNames: ["pikachu"],
      opponentTeamNames: ["charizard"],
    },
  ],
};

const trainerStats = {
  wins: 1,
  losses: 0,
  draws: 0,
  winRate: 100,
  points: 100,
  mctsWins: 0,
  unlockedTitles: [],
  activeTitle: TRAINER_TITLES[0],
  nextTitle: null,
  progressPct: 100,
  totalBattles: 1,
};

describe("Account art cards", () => {
  it("renders the banner card with identity, level, local id and four stats", () => {
    const html = renderToStaticMarkup(
      createElement(ProfileBannerCard, {
        account,
        trainerStats,
        isZh: false,
        editing: false,
        onToggleEdit: () => undefined,
      })
    );
    expect(html).toContain("acct-profile-card");
    expect(html).toContain("Theme Tester");
    expect(html).toContain("@tester");
    expect(html).toContain("Lv");
    expect(html).toContain("Wins");
    expect(html).toContain("Win rate");
    expect(html).toContain("Points");
    expect(html).toContain("Teams");
    expect(html).toContain("Edit Profile");
    expect(html).toMatch(/ID<\/small><b>\d{4} \d{4}<\/b>/);
  });

  it("renders the mastery evolution line in both languages", () => {
    const en = renderToStaticMarkup(
      createElement(MasteryEvolutionCard, { points: 100, isZh: false })
    );
    expect(en).toContain("acct-mastery-card");
    expect(en).toContain("Mastery evolution line");
    expect(en).toContain("100 pts");
    expect(en).toContain("Gastly");
    expect(en).toContain("Haunter");
    expect(en).toContain("Who&#x27;s that?");
    expect(en).toContain("25% · Lv 5");
    expect(en).toContain('data-state="past"');
    expect(en).toContain('data-state="active"');
    expect(en).toContain('data-state="next"');

    const zh = renderToStaticMarkup(
      createElement(MasteryEvolutionCard, { points: 0, isZh: true })
    );
    expect(zh).toContain("精通进化线");
    expect(zh).toContain("鬼斯");
    expect(zh).toContain("它是谁？");
  });

  it("renders today's ledger, stats and a primary daily challenge CTA", async () => {
    await i18n.changeLanguage("en");
    const html = renderToStaticMarkup(
      createElement(DayReceiptCard, { account, isZh: false, now })
    );
    expect(html).toContain("acct-day-receipt");
    expect(html).toContain("DAY RECEIPT");
    expect(html).toContain("Local battle · Normal");
    expect(html).toContain("Win +15 pts");
    expect(html).toContain('href="#/daily-challenge"');
    expect(html).toContain("Play daily challenge");
    expect(html).toContain('href="#/account/history"');
    expect(html).toContain("Full receipt");
    expect(html).toContain("TRAINER ID");
    expect(html).toContain("1 played");

    await i18n.changeLanguage("zh");
    const zh = renderToStaticMarkup(
      createElement(DayReceiptCard, {
        account: {
          ...account,
          battleHistory: [
            { ...account.battleHistory[0], id: "zh-normal", endedAt: morning },
            {
              ...account.battleHistory[0],
              id: "zh-hard",
              aiDifficulty: "hard",
              endedAt: morning + 60_000,
            },
            {
              ...account.battleHistory[0],
              id: "zh-mcts",
              aiDifficulty: "mcts",
              endedAt: morning + 120_000,
            },
          ],
        },
        isZh: true,
        now,
      })
    );
    expect(zh).toContain("本地对战 · 普通");
    expect(zh).toContain("本地对战 · 困难");
    expect(zh).toContain("本地对战 · 蒙特卡洛");
    expect(zh).toContain("胜 +15 积分");
    expect(zh).toContain("今日");
    expect(zh).toContain("训练家 ID");
    expect(zh).not.toContain("Normal");
    expect(zh).not.toContain("Hard");
    expect(zh).not.toContain("Mcts");
    expect(zh).not.toContain("+15 pts");
    expect(zh).not.toContain("TODAY");
    expect(zh).not.toContain("TRAINER ID");

    const empty = renderToStaticMarkup(
      createElement(DayReceiptCard, {
        account: { ...account, battleHistory: [] },
        isZh: true,
        now,
      })
    );
    expect(empty).toContain("尚无已结算对战");
    expect(empty).toContain("进入每日挑战");
    expect(empty).toContain("0 场对战");
  });

  it("shows the newest four battles of a six-battle day and counts the hidden older ones", async () => {
    await i18n.changeLanguage("en");
    const sixBattles = Array.from({ length: 6 }, (_, index) => ({
      ...account.battleHistory[0],
      id: `b${index}`,
      endedAt: morning + index * 60_000,
      aiDifficulty: "hard",
      winner: (index < 2 ? "opponent" : "player") as "opponent" | "player",
    }));
    const html = renderToStaticMarkup(
      createElement(DayReceiptCard, {
        account: { ...account, battleHistory: sixBattles },
        now,
      })
    );
    expect(html.match(/Win \+20 pts/g)).toHaveLength(4);
    expect(html).not.toContain("Loss +2 pts");
    expect(html).toContain("+2 more in the full receipt");
  });
});
