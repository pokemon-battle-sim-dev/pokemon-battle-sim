import { describe, expect, it } from "vitest";
import {
  GUIDES,
  GUIDE_SLUGS,
  getGuide,
  guideForLanguage,
  guideSectionId,
  type GuideArticle,
} from "./guides";

/** Hash routes the app serves; guide links must stay inside this set. */
const KNOWN_ROUTES = new Set([
  "#/",
  "#/team",
  "#/pokedex",
  "#/types",
  "#/daily-challenge",
  "#/tower",
  "#/account",
  "#/games",
  "#/teams",
  "#/champion",
  "#/pvp",
  "#/battle",
]);
const GUIDE_HREF = /^#\/guides\/([a-z0-9-]+)$/;

function isNonEmpty(value: string): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

function assertArticle(article: GuideArticle, label: string) {
  expect(isNonEmpty(article.title), `${label}: title`).toBe(true);
  expect(isNonEmpty(article.description), `${label}: description`).toBe(true);
  expect(isNonEmpty(article.lede), `${label}: lede`).toBe(true);
  expect(article.description.length, `${label}: description length`).toBeGreaterThan(40);
  expect(article.readingMinutes, `${label}: reading minutes`).toBeGreaterThan(0);
  expect(article.sections.length, `${label}: section count`).toBeGreaterThanOrEqual(4);
  expect(article.faq.length, `${label}: faq count`).toBeGreaterThanOrEqual(3);

  const headings = article.sections.map((section) => section.heading);
  expect(new Set(headings).size, `${label}: unique headings`).toBe(headings.length);

  for (const section of article.sections) {
    expect(isNonEmpty(section.heading), `${label}: heading`).toBe(true);
    const paragraphs = section.paragraphs ?? [];
    const steps = section.steps ?? [];
    const links = section.links ?? [];
    expect(paragraphs.length + steps.length, `${label}: ${section.heading} has body text`).toBeGreaterThan(0);
    for (const paragraph of paragraphs) expect(isNonEmpty(paragraph), `${label}: paragraph`).toBe(true);
    for (const step of steps) expect(isNonEmpty(step), `${label}: step`).toBe(true);
    for (const link of links) {
      expect(isNonEmpty(link.label), `${label}: link label`).toBe(true);
      const guideMatch = GUIDE_HREF.exec(link.href);
      if (guideMatch) {
        expect(GUIDE_SLUGS, `${label}: ${link.href}`).toContain(guideMatch[1]);
      } else {
        expect(KNOWN_ROUTES.has(link.href), `${label}: ${link.href}`).toBe(true);
      }
    }
  }

  for (const item of article.faq) {
    expect(isNonEmpty(item.q), `${label}: faq question`).toBe(true);
    expect(isNonEmpty(item.a), `${label}: faq answer`).toBe(true);
  }
}

describe("guides content", () => {
  it("ships the four planned guides, in a fixed order", () => {
    expect(GUIDE_SLUGS).toEqual([
      "first-vgc-team",
      "team-from-tournament-data",
      "pokemon-team-builders-compared",
      "pokemon-type-chart-guide",
    ]);
    expect(GUIDES.map((entry) => entry.slug)).toEqual(GUIDE_SLUGS);
  });

  it("gives every guide a complete, substantive English and Chinese article", () => {
    for (const entry of GUIDES) {
      assertArticle(entry.en, `${entry.slug}/en`);
      assertArticle(entry.zh, `${entry.slug}/zh`);
      expect(entry.updated, `${entry.slug}: updated date`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(entry.updated)), `${entry.slug}: parseable date`).toBe(false);
    }
  });

  it("keeps both languages structurally parallel", () => {
    for (const entry of GUIDES) {
      const { en, zh } = entry;
      expect(zh.sections.length, `${entry.slug}: sections`).toBe(en.sections.length);
      expect(zh.faq.length, `${entry.slug}: faq`).toBe(en.faq.length);
      expect(zh.readingMinutes, `${entry.slug}: minutes`).toBe(en.readingMinutes);
      en.sections.forEach((section, index) => {
        const translated = zh.sections[index];
        expect((translated.paragraphs ?? []).length, `${entry.slug}#${index} paragraphs`).toBe(
          (section.paragraphs ?? []).length
        );
        expect((translated.steps ?? []).length, `${entry.slug}#${index} steps`).toBe((section.steps ?? []).length);
        expect(
          (translated.links ?? []).map((link) => link.href),
          `${entry.slug}#${index} links`
        ).toEqual((section.links ?? []).map((link) => link.href));
      });
    }
  });

  it("keeps the Chinese text in Chinese (no English article copied over)", () => {
    for (const entry of GUIDES) {
      expect(entry.zh.title, `${entry.slug}: zh title`).not.toBe(entry.en.title);
      expect(/[\u4e00-\u9fff]/.test(entry.zh.title), `${entry.slug}: zh title has Han characters`).toBe(true);
      expect(/[\u4e00-\u9fff]/.test(entry.zh.lede), `${entry.slug}: zh lede has Han characters`).toBe(true);
      for (const section of entry.zh.sections) {
        expect(/[\u4e00-\u9fff]/.test(section.heading), `${entry.slug}: zh heading`).toBe(true);
      }
    }
  });

  it("uses unique titles and descriptions so the index cards never repeat", () => {
    for (const language of ["en", "zh"] as const) {
      const titles = GUIDES.map((entry) => entry[language].title);
      const descriptions = GUIDES.map((entry) => entry[language].description);
      expect(new Set(titles).size).toBe(titles.length);
      expect(new Set(descriptions).size).toBe(descriptions.length);
    }
  });

  it("only links to guides that exist", () => {
    for (const entry of GUIDES) {
      for (const article of [entry.en, entry.zh]) {
        for (const section of article.sections) {
          for (const link of section.links ?? []) {
            const match = GUIDE_HREF.exec(link.href);
            if (!match) continue;
            expect(GUIDE_SLUGS, `${entry.slug} → ${link.href}`).toContain(match[1]);
          }
        }
      }
    }
  });

  it("looks guides up by slug and tolerates unknown or empty input", () => {
    expect(getGuide("first-vgc-team")?.slug).toBe("first-vgc-team");
    expect(getGuide("nope")).toBeNull();
    expect(getGuide("")).toBeNull();
    expect(getGuide(null)).toBeNull();
    expect(getGuide(undefined)).toBeNull();
    expect(getGuide("__proto__")).toBeNull();
    expect(getGuide("toString")).toBeNull();
  });

  it("picks the article language from the i18n code, English as the fallback", () => {
    const entry = GUIDES[0];
    expect(guideForLanguage(entry, "zh")).toBe(entry.zh);
    expect(guideForLanguage(entry, "zh-CN")).toBe(entry.zh);
    expect(guideForLanguage(entry, "en")).toBe(entry.en);
    expect(guideForLanguage(entry, "pt")).toBe(entry.en);
    expect(guideForLanguage(entry, "")).toBe(entry.en);
  });

  it("builds stable, unique section anchors", () => {
    const ids = GUIDES[0].en.sections.map((_, index) => guideSectionId(GUIDES[0].slug, index));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe("guide-first-vgc-team-section-1");
  });
});
