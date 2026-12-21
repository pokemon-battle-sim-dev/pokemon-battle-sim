import { describe, expect, it } from "vitest";
import {
  REFERENCE_KIND_KEYS,
  REFERENCE_PAGES,
  REFERENCE_PAGE_IDS,
  getReferencePage,
  isReferencePageId,
  type ReferencePageKind,
} from "./catalog";
import { QUIZ_QUESTIONS } from "./quizData";

/** Hash routes this simulator actually serves. */
const KNOWN_ROUTES = new Set([
  "#/team",
  "#/pokedex",
  "#/types",
  "#/battle",
  "#/daily-challenge",
  "#/pvp",
  "#/account",
  "#/games",
  "#/teams",
  "#/champion",
  "#/tower",
  "#/",
]);

const EXPECTED_IDS = [
  "journeys",
  "forum",
  "meta",
  "tools",
  "guides",
  "pokepuzzle",
  "tierlist",
  "quiz",
  "battlesFriends",
  "library",
  "gyms",
];

describe("reference catalog", () => {
  it("covers exactly the eleven reference-rail destinations", () => {
    expect(REFERENCE_PAGE_IDS).toEqual(EXPECTED_IDS);
    expect(new Set(REFERENCE_PAGE_IDS).size).toBe(EXPECTED_IDS.length);
  });

  it("gives every page honest, non-empty copy and a valid kind", () => {
    const kinds: ReferencePageKind[] = ["readonly", "deferred", "prototype"];
    for (const page of REFERENCE_PAGES) {
      expect(page.id).toBe(page.id.trim());
      expect(kinds).toContain(page.kind);
      for (const text of [page.kicker, page.title, page.lead, page.statusNote]) {
        expect(text.trim().length).toBeGreaterThan(0);
      }
      // The status note is where the page admits what it cannot do yet.
      expect(page.statusNote.length).toBeGreaterThan(30);
      expect(REFERENCE_KIND_KEYS[page.kind]).toMatch(/^reference\./);
    }
  });

  it("only sends action links to routes this simulator serves", () => {
    for (const page of REFERENCE_PAGES) {
      for (const action of page.actions ?? []) {
        expect(KNOWN_ROUTES.has(action.to), `${page.id} → ${action.to}`).toBe(true);
        expect(action.label.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("has unique card titles inside each section and at least one sample card", () => {
    for (const page of REFERENCE_PAGES) {
      if (page.id === "quiz") continue;
      expect(page.sections.length + (page.board ? 1 : 0)).toBeGreaterThan(0);
      for (const section of page.sections) {
        expect(section.title.trim().length).toBeGreaterThan(0);
        expect(section.cards.length).toBeGreaterThan(0);
        const titles = section.cards.map((card) => card.title);
        expect(new Set(titles).size, `${page.id}/${section.id}`).toBe(titles.length);
        for (const card of section.cards) {
          expect(card.title.trim().length).toBeGreaterThan(0);
          expect(card.body ?? card.meta ?? "").not.toBe("");
        }
      }
    }
  });

  it("keeps deferred pages out of the prototype kind and says why they are waiting", () => {
    const deferred = REFERENCE_PAGES.filter((page) => page.kind === "deferred");
    expect(deferred.map((page) => page.id).sort()).toEqual(["forum", "pokepuzzle"]);
    for (const page of deferred) {
      expect(page.statusNote.toLowerCase()).toContain("not connected");
    }
    const prototypes = REFERENCE_PAGES.filter((page) => page.kind === "prototype");
    expect(prototypes.map((page) => page.id)).toEqual(["quiz"]);
  });

  it("labels every sample tier-list row and keeps tiers unique", () => {
    const tierlist = getReferencePage("tierlist");
    expect(tierlist?.board).toBeTruthy();
    const rows = tierlist?.board?.rows ?? [];
    expect(rows.map((row) => row.tier)).toEqual(["S", "A", "B", "C", "D"]);
    for (const row of rows) {
      expect(row.entries.length).toBeGreaterThan(0);
    }
  });

  it("answers lookups only for known ids", () => {
    for (const id of EXPECTED_IDS) {
      expect(isReferencePageId(id)).toBe(true);
      expect(getReferencePage(id)?.id).toBe(id);
    }
    for (const bad of [null, undefined, "", "home", "battles_friends", "tower", "REF"]) {
      expect(isReferencePageId(bad)).toBe(false);
      expect(getReferencePage(bad)).toBeNull();
    }
  });
});

describe("quiz sample data", () => {
  it("has five well-formed questions with the answer among the options", () => {
    expect(QUIZ_QUESTIONS).toHaveLength(5);
    const ids = QUIZ_QUESTIONS.map((question) => question.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const question of QUIZ_QUESTIONS) {
      expect(question.entry.trim().length).toBeGreaterThan(20);
      expect(question.types.length).toBeGreaterThan(0);
      expect(question.options).toContain(question.answer);
      expect(new Set(question.options).size).toBe(question.options.length);
      expect(question.options.length).toBeGreaterThanOrEqual(3);
    }
  });
});
