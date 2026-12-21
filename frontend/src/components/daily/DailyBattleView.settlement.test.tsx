import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { BattleEvent, BattleStateResponse, TeamMemberInfo } from "../../types";
import { defaultDailyState, getDailyInfo } from "../../utils/dailyChallenge";
import { DailyBattleSettlement } from "./DailyBattleView";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, fallback?: unknown) => (typeof fallback === "string" ? fallback : key),
      i18n: { language: "en" },
    }),
  };
});

vi.mock("./DailySettlementCard", () => ({
  DailySettlementCard: ({ onHome }: { onHome: () => void }) =>
    createElement(
      "section",
      { "data-testid": "daily-reward-slot" },
      createElement("button", { type: "button", "data-testid": "daily-home", onClick: onHome }, "Daily home")
    ),
}));

function makeMember(name: string, fainted: boolean): TeamMemberInfo {
  return {
    id: name,
    name,
    species: name,
    transformed_into: null,
    level: 50,
    ability: "Blaze",
    current_hp: fainted ? 0 : 100,
    max_hp: 100,
    fainted,
    status: null,
    types: ["fire"],
    stat_stages: {},
    substitute_hp: 0,
    volatile_statuses: {},
    moves: [],
  };
}

function makeEvent(partial: Partial<BattleEvent> & Pick<BattleEvent, "type" | "sequence" | "turn">): BattleEvent {
  return {
    actor: null,
    target: null,
    move: null,
    amount: null,
    stat: null,
    delta: null,
    status: null,
    text: "",
    hp_player: null,
    hp_opponent: null,
    max_hp_player: null,
    max_hp_opponent: null,
    name_player: null,
    name_opponent: null,
    species_player: null,
    species_opponent: null,
    stat_player: null,
    stat_opponent: null,
    status_player: null,
    status_opponent: null,
    volatile_status_player: null,
    volatile_status_opponent: null,
    substitute_hp_player: null,
    substitute_hp_opponent: null,
    ...partial,
  };
}

const player = makeMember("charizard", true);
const opponent = makeMember("blastoise", false);
const state: BattleStateResponse = {
  battle_id: "daily-test",
  status: "finished",
  mode: "normal",
  turn_count: 2,
  winner: "player",
  player_idx: 0,
  opponent_idx: 0,
  needs_switch: false,
  available_actions: { move: false, switch: false, needs_switch: false, finished: true },
  environment: {},
  player_team: [player],
  opponent_team: [opponent],
  player_active: player,
  opponent_active: opponent,
};

const events: BattleEvent[] = [
  makeEvent({
    type: "damage",
    sequence: 1,
    turn: 1,
    actor: "player",
    target: "opponent",
    move: "flamethrower",
    amount: 100,
    name_player: "Charizard",
    name_opponent: "Blastoise",
    hp_player: 100,
    hp_opponent: 0,
    max_hp_player: 100,
    max_hp_opponent: 100,
    text: "Charizard used Flamethrower!",
  }),
  makeEvent({
    type: "faint",
    sequence: 2,
    turn: 1,
    target: "opponent",
    name_opponent: "Blastoise",
    text: "Blastoise fainted!",
  }),
];

function renderSettlement(won: boolean): string {
  return renderToStaticMarkup(
    createElement(DailyBattleSettlement, {
      info: getDailyInfo("2026-12-21"),
      settlement: {
        state: defaultDailyState(),
        reward: null,
        won,
        timedOut: false,
        turns: 2,
      },
      events,
      state,
      aiLabel: "Elite Four Trial · T3",
      returnLabel: "Back to challenge hub",
      ariaLabel: "Daily Challenge result",
      onRetry: () => {},
      onBackToHub: () => {},
      onHome: () => {},
    })
  );
}

describe("DailyBattleSettlement", () => {
  it("renders the full battle summary with the daily reward slot before the recap strip", () => {
    const html = renderSettlement(true);
    const heroIndex = html.indexOf('class="summary-hero');
    const rewardIndex = html.indexOf('data-testid="daily-reward-slot"');
    const recapIndex = html.indexOf('class="summary-recap"');

    expect(html).toContain('class="battle-summary-card"');
    expect(html).toContain('class="summary-hero summary-hero-win"');
    expect(heroIndex).toBeGreaterThan(-1);
    expect(rewardIndex).toBeGreaterThan(heroIndex);
    expect(recapIndex).toBeGreaterThan(rewardIndex);
    expect(html).toContain('aria-label="Battle recap"');
    expect(html).toContain("summary-recap-grid");
    expect(html).toContain("Flamethrower");
    expect(html).toContain("summary-log");
    expect(html).toContain("Charizard used Flamethrower!");
    expect(html).toContain("Back to challenge hub");
    expect(html).toContain("battle.playAgain");
    expect(html).toContain('data-testid="daily-home"');
    expect(html).not.toContain('class="summary-rewards"');
  });

  it("uses the defeat hero for a lost or timed-out daily battle", () => {
    const html = renderSettlement(false);
    expect(html).toContain('class="summary-hero summary-hero-lose"');
    expect(html).toContain("battle.lose");
    expect(html).toContain('data-testid="daily-reward-slot"');
  });
});
