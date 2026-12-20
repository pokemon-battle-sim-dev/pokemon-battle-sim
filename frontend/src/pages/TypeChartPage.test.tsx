import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TYPE_CHART } from "../battle/engine/typeChart";
import { ALL_TYPES } from "../utils/format";
import { TypeChartPage } from "./TypeChartPage";

// The page only needs `t`; render it with identity translation keys so the test
// asserts the matrix data rather than localized copy. Keep the real exports
// (`initReactI18next`) because importing the page also initializes i18n.
vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({ t: (key: string) => key }),
  };
});

const EXPECTED_TYPES = [
  "normal",
  "fire",
  "water",
  "electric",
  "grass",
  "ice",
  "fighting",
  "poison",
  "ground",
  "flying",
  "psychic",
  "bug",
  "rock",
  "ghost",
  "dragon",
  "dark",
  "steel",
  "fairy",
];

const html = renderToStaticMarkup(createElement(TypeChartPage, { onBack: () => {} }));

interface Cell {
  className: string;
  attacker: string;
  defender: string;
  mult: number;
  label: string;
}

function parseCells(markup: string): Cell[] {
  const cellRe =
    /<div class="(tc-cell [^"]+)" title="([a-z]+) → ([a-z]+): ([0-9.]+)×"(?: style="[^"]*")?>([^<]*)<\/div>/g;
  const cells: Cell[] = [];
  for (const m of markup.matchAll(cellRe)) {
    cells.push({
      className: m[1],
      attacker: m[2],
      defender: m[3],
      mult: Number(m[4]),
      label: m[5],
    });
  }
  return cells;
}

describe("TypeChartPage", () => {
  it("renders the 18 attacking types as rows and 18 defending types as columns", () => {
    const colheads = [...html.matchAll(/class="tc-colhead" title="([a-z]+)"/g)].map((m) => m[1]);
    const rowheads = [...html.matchAll(/class="tc-rowhead"[^>]*>(.*?)<\/button>/g)].map((m) =>
      m[1].replace(/<[^>]+>/g, "")
    );

    expect(colheads).toEqual(EXPECTED_TYPES);
    expect(rowheads).toEqual(EXPECTED_TYPES);
    expect(new Set(rowheads).size).toBe(18);
    expect(rowheads.slice().sort()).toEqual(ALL_TYPES.slice().sort());
  });

  it("renders the full 18×18 matrix (324 cells) including neutral matchups", () => {
    const cells = parseCells(html);
    expect(cells).toHaveLength(18 * 18);
    // No duplicate/missing attacker→defender pair.
    expect(new Set(cells.map((c) => `${c.attacker}>${c.defender}`)).size).toBe(18 * 18);
    // Every cell carries exactly one effectiveness class plus the lit state
    // (nothing is dimmed while no row is selected).
    const effectivenessClasses = ["tc-strong", "tc-weak", "tc-immune", "tc-neutral"];
    for (const cell of cells) {
      const tokens = cell.className.split(" ");
      expect(tokens).toHaveLength(3);
      expect(tokens.filter((t) => effectivenessClasses.includes(t))).toHaveLength(1);
      expect(tokens[2]).toBe("tc-lit");
    }
  });

  it("agrees with the battle engine's TYPE_CHART for every one of the 324 matchups", () => {
    const cells = parseCells(html);
    const mismatches: string[] = [];
    for (const cell of cells) {
      const engine = TYPE_CHART[cell.attacker]?.[cell.defender] ?? 1;
      if (cell.mult !== engine) {
        mismatches.push(`${cell.attacker} → ${cell.defender}: page ${cell.mult}× vs engine ${engine}×`);
      }
    }
    expect(mismatches).toEqual([]);
  });

  it("labels and tints each cell according to its multiplier", () => {
    const cells = parseCells(html);
    for (const cell of cells) {
      const where = `${cell.attacker} → ${cell.defender} (${cell.mult}×)`;
      const expectedLabel = cell.mult === 0 ? "0" : cell.mult < 1 ? "½" : cell.mult > 1 ? "2" : "—";
      const expectedClass =
        cell.mult === 0 ? "tc-immune" : cell.mult < 1 ? "tc-weak" : cell.mult > 1 ? "tc-strong" : "tc-neutral";
      expect(cell.label, where).toBe(expectedLabel);
      expect(cell.className.split(" ")[1], where).toBe(expectedClass);
    }
    // All four effectiveness kinds actually occur in the matrix.
    const kinds = new Set(cells.map((c) => c.className.split(" ")[1]));
    expect(kinds).toEqual(new Set(["tc-strong", "tc-weak", "tc-immune", "tc-neutral"]));
  });

  it("pins a few canonical matchups so a shared data regression cannot hide", () => {
    const cells = parseCells(html);
    const mult = (a: string, d: string) => cells.find((c) => c.attacker === a && c.defender === d)!.mult;

    expect(mult("normal", "ghost")).toBe(0);
    expect(mult("electric", "ground")).toBe(0);
    expect(mult("ground", "flying")).toBe(0);
    expect(mult("fighting", "ghost")).toBe(0);
    expect(mult("ghost", "normal")).toBe(0);
    expect(mult("dragon", "fairy")).toBe(0);
    expect(mult("fairy", "dragon")).toBe(2);
    expect(mult("steel", "fairy")).toBe(2);
    expect(mult("fire", "grass")).toBe(2);
    expect(mult("water", "fire")).toBe(2);
    expect(mult("electric", "flying")).toBe(2);
    expect(mult("dark", "fairy")).toBe(0.5);
    expect(mult("bug", "fairy")).toBe(0.5);
    expect(mult("ice", "dragon")).toBe(2);
    expect(mult("poison", "steel")).toBe(0);
    expect(mult("fighting", "normal")).toBe(2);
    expect(mult("fire", "water")).toBe(0.5);
    expect(mult("water", "water")).toBe(0.5);
    expect(mult("normal", "normal")).toBe(1);
  });
});

describe("TYPE_CHART data completeness", () => {
  it("has exactly the 18 types as rows and only known defender types", () => {
    const rows = Object.keys(TYPE_CHART);
    expect(rows.slice().sort()).toEqual(EXPECTED_TYPES.slice().sort());
    for (const row of rows) {
      for (const [defender, value] of Object.entries(TYPE_CHART[row])) {
        expect(EXPECTED_TYPES, `${row} → ${defender}`).toContain(defender);
        expect([0, 0.5, 1, 2], `${row} → ${defender}`).toContain(value);
      }
      // Rows only list non-neutral (≠1) exceptions; 1× entries are omitted and
      // default to neutral in the engine.
      for (const value of Object.values(TYPE_CHART[row])) {
        expect(value).not.toBe(1);
      }
    }
  });
});
