import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { BuiltPokemon, TeamEntryInput } from "../types";
import { TowerEntryCard } from "./TowerEntryCard";
import { TowerOverview } from "./TowerOverview";
import { TowerRunBar } from "./TowerParts";
import type { TowerTeamOption } from "./towerModel";
import type { TowerConfig, TowerRecord } from "./types";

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

const CONFIG: TowerConfig = {
  maxFloors: 10,
  rewardCpPerFloor: 20,
  seedVersion: 1,
  bonuses: {
    bandFirstClearCp: 50,
    championFloor: 10,
    championFirstClearCp: 100,
    championRepeatClearCp: 25,
  },
  bands: [
    { floorMin: 1, floorMax: 2, teamSize: 3, aiLevel: "easy", ivMin: 0.82, ivMax: 0.9, rewardCp: 10 },
    { floorMin: 3, floorMax: 4, teamSize: 3, aiLevel: "normal", ivMin: 0.84, ivMax: 0.92, rewardCp: 15 },
    { floorMin: 5, floorMax: 6, teamSize: 4, aiLevel: "hard", ivMin: 0.88, ivMax: 0.96, rewardCp: 20 },
    { floorMin: 7, floorMax: 8, teamSize: 4, aiLevel: "hard", ivMin: 0.96, ivMax: 1.02, rewardCp: 30 },
    { floorMin: 9, floorMax: 10, teamSize: 5, aiLevel: "hard", ivMin: 0.9, ivMax: 0.98, rewardCp: 40 },
  ],
};

const RECORD: TowerRecord = { bestFloor: 3, totalWins: 3, totalRuns: 1, totalCp: 60 };

function mon(name: string, level = 50): BuiltPokemon {
  return {
    name,
    level,
    types: ["fire", "flying"],
    ability: "blaze",
    stats: { hp: 153, attack: 84, defense: 78, "special-attack": 109, "special-defense": 85, speed: 100 },
    max_hp: 153,
    current_hp: 153,
    moves: [],
    nickname: null,
    nature: "neutral",
    base_stats: null,
    weight: 90,
    sprite_url: null,
    status: null,
  };
}

const TEAM_OPTIONS: TowerTeamOption[] = [
  {
    id: "builder",
    source: "builder",
    label: "Kanto Classics",
    entries: [
      { id: "slot-1", pokemon: mon("Charizard") },
      { id: "slot-2", pokemon: mon("Pikachu", 48) },
    ] satisfies TeamEntryInput[],
  },
  {
    id: "saved:s1",
    source: "saved",
    label: "Saved Team",
    entries: [{ id: "s1-1", pokemon: mon("Lapras") }],
  },
];

function renderOverview(overrides: Partial<Parameters<typeof TowerOverview>[0]> = {}): string {
  const noop = () => undefined;
  return renderToStaticMarkup(
    createElement(TowerOverview, {
      config: CONFIG,
      record: RECORD,
      teamOptions: TEAM_OPTIONS,
      selectedTeamId: "builder",
      onSelectTeam: noop,
      onStart: noop,
      starting: false,
      setupErrorKey: null,
      onGoTeam: noop,
      onExit: noop,
      ...overrides,
    })
  );
}

describe("TowerOverview", () => {
  it("renders the setup shell with squad options, the selected squad preview and a ready Start button", () => {
    const html = renderOverview();
    expect(html).toContain('data-testid="tower-overview"');
    expect(html).toContain("tower.overview.setupTitle");
    expect(html).toContain("Kanto Classics");
    expect(html).toContain("Saved Team");
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html).toContain("Charizard");
    expect(html).toContain("Pikachu");
    expect(html).toContain("tower.overview.start");
    expect(html).toContain("tower.overview.lockNote");
    expect(html).not.toContain("tower.overview.emptyTitle");
    expect(html).not.toContain("tower-spinner--sm");
  });

  it("shows the empty state with a route to the team builder when there is no usable squad", () => {
    const html = renderOverview({ teamOptions: [], selectedTeamId: null });
    expect(html).toContain("tower-empty");
    expect(html).toContain("tower.overview.emptyTitle");
    expect(html).toContain("tower.overview.emptyBody");
    expect(html).toContain("tower.overview.emptyCta");
    expect(html).not.toContain("tower.overview.start");
    expect(html).not.toContain("tower.overview.lockNote");
  });

  it("disables team selection and shows a busy Start button while a run is starting", () => {
    const html = renderOverview({ starting: true });
    expect(html).toContain("tower-spinner--sm");
    expect(html).toContain("tower.overview.starting");
    expect(html).not.toContain("tower.overview.start<");
    expect(html.match(/disabled=""/g)?.length).toBeGreaterThanOrEqual(TEAM_OPTIONS.length + 1);
  });

  it("shows a translated setup error notice when starting failed", () => {
    const html = renderOverview({ setupErrorKey: "tower.errors.invalidTeam" });
    expect(html).toContain("tower.errors.invalidTeam");
  });

  it("previews band rewards on every rung and marks the best floor as current", () => {
    const html = renderOverview();
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="tower.overview.floorAriaReward" aria-current="step"');
    expect(html.match(/tower-ladder__reward/g)).toHaveLength(10);
    expect(html).toContain("tower.overview.floorRewardNote");
    expect(html).toContain("tower.chips.reward");
    expect(html).toContain("tower.overview.bonusNote");
    expect(html).toContain("tower.record.cpScopeNote");
  });

  it("keeps reward previews usable when an older server omits bonus metadata", () => {
    const html = renderOverview({ config: { ...CONFIG, bonuses: undefined } });
    expect(html).not.toContain("tower.overview.bonusNote");
    expect(html.match(/tower-ladder__reward/g)).toHaveLength(10);
    expect(html).toContain("tower.chips.reward");
  });

  it("marks no rung current before the first floor has been cleared", () => {
    const html = renderOverview({ record: { bestFloor: 0, totalWins: 0, totalRuns: 0, totalCp: 0 } });
    expect(html).not.toContain('aria-current="step"');
    expect(html).not.toContain("is-current");
  });

  it("renders the landing entry card as a navigational call to action", () => {
    const html = renderToStaticMarkup(createElement(TowerEntryCard, { onOpen: () => undefined }));
    expect(html).toContain('data-testid="tower-entry-card"');
    expect(html).toContain('aria-labelledby="tower-entry-title"');
    expect(html).toContain("tower.entry.title");
    expect(html).toContain("tower.entry.cta");
    expect(html).toContain("tower.entry.cpWin");
    const bars = html.match(/class="tower-entry__bar(?:\s|")/g) ?? [];
    expect(bars).toHaveLength(10);
  });

  it("previews this floor's reward in the battle run bar and hides it when unknown", () => {
    const band = CONFIG.bands[2];
    const html = renderToStaticMarkup(
      createElement(TowerRunBar, {
        floor: 5,
        maxFloors: 10,
        band,
        rewardCp: 20,
        onRetire: () => undefined,
      })
    );
    expect(html).toContain("tower.battle.rewardPreview");
    expect(html).toContain("tower.battle.rewardPreviewAria");
    expect(html).not.toContain("tower.battle.cpChip");
    const hidden = renderToStaticMarkup(
      createElement(TowerRunBar, {
        floor: 5,
        maxFloors: 10,
        band,
        rewardCp: null,
        onRetire: () => undefined,
      })
    );
    expect(hidden).not.toContain("tower-run-bar__cp");
    expect(hidden).toContain("tower.battle.floorChip");
  });

  it("hides the Choose the team section when an active climb is already in progress", () => {
    const initialHtml = renderOverview();
    expect(initialHtml).toContain('id="tower-setup"');

    const activeHtml = renderOverview({
      activeRunBanner: {
        floor: 3,
        maxFloors: 10,
        onResume: () => undefined,
      },
    });
    expect(activeHtml).not.toContain('id="tower-setup"');
    expect(activeHtml).toContain("Resume Floor 3");
  });
});
