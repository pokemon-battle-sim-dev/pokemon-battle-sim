import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { BuiltPokemon, TeamEntryInput } from "../../../types";
import { typeColor } from "../../../utils/typeColors";
import { SquadCard } from "./SquadCard";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, params?: Record<string, unknown>) =>
        key.replace(/\{\{(\w+)\}\}/g, (match, name: string) =>
          params && name in params ? String(params[name]) : match,
        ),
    }),
  };
});

const noop = () => undefined;

function pokemon(name: string, type: string): BuiltPokemon {
  return {
    name,
    level: 50,
    types: [type],
    ability: "Test Ability",
    stats: {},
    max_hp: 120,
    current_hp: 120,
    moves: [],
    nickname: null,
    nature: "neutral",
    base_stats: null,
    weight: 60,
  } as unknown as BuiltPokemon;
}

function entry(id: string, name: string, type: string): TeamEntryInput {
  return { id, pokemon: pokemon(name, type) } as TeamEntryInput;
}

function renderCard(overrides: Partial<Parameters<typeof SquadCard>[0]> = {}): string {
  return renderToStaticMarkup(
    createElement(SquadCard, {
      name: "",
      linkedTeamName: null,
      team: [],
      grade: "A",
      score: 88,
      covered: 16,
      total: 18,
      sharedWeakCount: 1,
      analysisOpen: false,
      onToggleAnalysis: noop,
      onRename: noop,
      onEdit: noop,
      onDuplicate: noop,
      onRemove: noop,
      onEmptySlot: noop,
      onAddSlot: noop,
      onReorder: noop,
      ...overrides,
    }),
  );
}

describe("SquadCard", () => {
  it("shows the name placeholder, 0 / 6 count and six empty slot buttons", () => {
    const html = renderCard();
    expect(html).toContain("builderUi.squad.namePlaceholder");
    expect(html).toContain("builderUi.squad.count");
    expect(html).toContain('aria-valuenow="0"');
    expect(html).toContain("builderUi.squad.empty");
    expect(html.match(/aria-label="builderUi\.squad\.addSlot"/g)).toHaveLength(6);
    expect(html.match(/bg-surface-hover/g)?.length).toBeGreaterThanOrEqual(6);
  });

  it("renders a full squad with type-coloured progress segments and the trimmed name", () => {
    const team = [
      entry("a", "charizard", "fire"),
      entry("b", "pikachu", "electric"),
      entry("c", "snorlax", "normal"),
      entry("d", "lapras", "water"),
      entry("e", "garchomp", "dragon"),
      entry("f", "mewtwo", "psychic"),
    ];
    const html = renderCard({ team, name: "  Kanto Aces  " });
    expect(html).toContain("Kanto Aces");
    expect(html).not.toContain("builderUi.squad.empty");
    expect(html).toContain('aria-valuenow="6"');
    expect(html.match(/aria-label="builderUi\.squad\.editSlot"/g)).toHaveLength(6);
    expect(html).toContain(`background-color:${typeColor("fire")}`);
    expect(html).toContain(`background-color:${typeColor("electric")}`);
    expect(html).not.toContain('aria-label="builderUi.squad.addSlot"');
  });

  it("keeps the mobile analysis toggle wired to the supplied grade and score", () => {
    const html = renderCard({ grade: "B", score: 74, team: [entry("a", "pikachu", "electric")] });
    expect(html).toContain('aria-controls="tb-team-analysis"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("builderUi.squad.summary");
    expect(html).toContain("builderUi.squad.showAnalysis");
  });

  it("shows the linked saved team chip when present", () => {
    const html = renderCard({ linkedTeamName: "Ranked Squad" });
    expect(html).toContain("builderUi.squad.linked");
    expect(html).toContain("truncate");
  });
});
