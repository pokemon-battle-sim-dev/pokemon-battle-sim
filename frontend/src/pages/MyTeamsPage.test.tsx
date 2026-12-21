import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SavedTeamRecord } from "../data/accountStore";
import { MyTeamsPage, prepareTeamForBuilder } from "./MyTeamsPage";

const state = vi.hoisted(() => ({
  account: null as null | { savedTeams: SavedTeamRecord[] },
  openModal: vi.fn(),
  replaceTeam: vi.fn(),
  setLinkedTeam: vi.fn(),
}));

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string) => key,
      i18n: { language: "en" },
    }),
  };
});

vi.mock("../store/account", () => ({
  useAccount: () => ({ account: state.account, openModal: state.openModal }),
}));

vi.mock("../store/teamBuilder", () => ({
  MAX_TEAM_SIZE: 6,
  useTeamBuilder: () => ({
    replaceTeam: state.replaceTeam,
    setLinkedTeam: state.setLinkedTeam,
  }),
}));

type Entry = SavedTeamRecord["entries"][number];
type Mon = Entry["pokemon"];

function mon(name: string): Mon {
  return {
    name,
    level: 50,
    types: ["grass", "poison"],
    ability: "overgrow",
    stats: { hp: 190, attack: 120, defense: 130, sp_attack: 150, sp_defense: 150, speed: 110 },
    max_hp: 190,
    current_hp: 190,
    moves: [],
    nickname: null,
    nature: "modest",
    base_stats: null,
    weight: 100.5,
    sprite_url: null,
    status: null,
  } as Mon;
}

function entry(id: string, name: string): Entry {
  return { id, pokemon: mon(name) };
}

function record(overrides: Partial<SavedTeamRecord> = {}): SavedTeamRecord {
  return {
    id: "team-1",
    name: "Sunday Bulwark",
    side: "player",
    savedAt: Date.UTC(2026, 11, 20, 12),
    entries: [entry("entry-1", "venusaur"), entry("entry-2", "charizard")],
    ...overrides,
  };
}

function render(account: { savedTeams: SavedTeamRecord[] } | null): string {
  state.account = account;
  return renderToStaticMarkup(
    createElement(MyTeamsPage, { onOpenBuilder: () => undefined }),
  );
}

beforeEach(() => {
  state.openModal.mockClear();
  state.replaceTeam.mockClear();
  state.setLinkedTeam.mockClear();
});

describe("MyTeamsPage", () => {
  it("asks signed-out trainers to sign in and shows no team list", () => {
    const html = render(null);
    expect(html).toContain('data-testid="my-teams-signed-out"');
    expect(html).toContain("myTeams.signedOutTitle");
    expect(html).toContain("myTeams.signIn");
    expect(html).toContain('href="#/team"');
    expect(html).not.toContain("data-team-id");
    expect(html).not.toContain("myTeams.emptyTitle");
  });

  it("shows an honest empty state when the account has no saved teams", () => {
    const html = render({ savedTeams: [] });
    expect(html).toContain('data-testid="my-teams-empty"');
    expect(html).toContain("myTeams.emptyTitle");
    expect(html).toContain('href="#/team"');
    expect(html).not.toContain('data-testid="my-teams-signed-out"');
    expect(html).not.toContain("data-team-id");
  });

  it("lists every saved team read-only with lead sprite, size, update and an edit link", () => {
    const opponent = record({
      id: "team-2",
      name: "Rival Rockets",
      side: "opponent",
      entries: [entry("entry-3", "gyarados")],
      savedAt: Date.UTC(2026, 11, 19, 8),
    });
    const html = render({ savedTeams: [record(), opponent] });

    expect([...html.matchAll(/data-team-id="([^"]+)"/g)].map((match) => match[1])).toEqual([
      "team-1",
      "team-2",
    ]);
    expect(html).toContain("Sunday Bulwark");
    expect(html).toContain("Rival Rockets");
    expect(html).toContain("myTeams.player");
    expect(html).toContain("myTeams.ai");
    expect(html).toContain("myTeams.updatedLabel");
    expect(html).toContain("myTeams.membersLabel");
    expect(html).toContain("myTeams.leadLabel");
    expect(html).toContain('href="#/team"');
    expect(html).toContain("myTeams.editAria");
    expect(html).toContain("/pokemon_thumbnails/venusaur.png");
    expect(html).toContain("/pokemon_thumbnails/gyarados.png");
    expect(html).not.toContain('data-testid="my-teams-signed-out"');
    expect(html).not.toContain('data-testid="my-teams-empty"');
  });
});

describe("prepareTeamForBuilder", () => {
  it("loads a cloned, re-id'd copy of the record, capped at six, and links it", () => {
    const entries = Array.from({ length: 8 }, (_, index) =>
      entry(`entry-${index}`, index === 0 ? "venusaur" : "pikachu"),
    );
    const source = record({ entries });

    prepareTeamForBuilder(source, state.replaceTeam, state.setLinkedTeam);

    expect(state.replaceTeam).toHaveBeenCalledTimes(1);
    const [loaded, side] = state.replaceTeam.mock.calls[0];
    expect(side).toBe("player");
    expect(loaded).toHaveLength(6);
    expect(loaded[0].id).not.toBe("entry-0");
    expect(loaded[0].pokemon).not.toBe(source.entries[0].pokemon);
    expect(loaded[0].pokemon.name).toBe("venusaur");
    expect(loaded.map((item: { pokemon: { name: string } }) => item.pokemon.name)).toEqual(
      Array(6).fill("pikachu").map((name, index) => (index === 0 ? "venusaur" : name)),
    );
    expect(source.entries).toHaveLength(8);
    expect(state.setLinkedTeam).toHaveBeenCalledWith("team-1", "Sunday Bulwark", "player");
  });

  it("keeps an opponent-side team on the opponent side", () => {
    prepareTeamForBuilder(
      record({ side: "opponent", entries: [entry("entry-1", "gyarados")] }),
      state.replaceTeam,
      state.setLinkedTeam,
    );
    expect(state.replaceTeam.mock.calls[0][1]).toBe("opponent");
    expect(state.setLinkedTeam).toHaveBeenCalledWith("team-1", "Sunday Bulwark", "opponent");
  });
});
