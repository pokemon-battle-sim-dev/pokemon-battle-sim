import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GUIDES } from "../content/guides";
import { GuidesPage } from "./GuidesPage";

let language = "en";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, options?: Record<string, unknown>) =>
        options ? `${key} ${JSON.stringify(options)}` : key,
      i18n: { language },
    }),
  };
});

function render(slug: string | null = null): string {
  return renderToStaticMarkup(createElement(GuidesPage, { slug }));
}

/** React escapes text nodes; compare against the same escaping. */
function esc(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
}

beforeEach(() => {
  language = "en";
});

describe("GuidesPage", () => {
  it("renders the index with one card per guide, each linking to its own article", () => {
    const html = render(null);
    expect(html).toContain('data-testid="guides-index"');
    expect(html).toContain('data-testid="guide-card-first-vgc-team"');
    for (const entry of GUIDES) {
      expect(html, entry.slug).toContain(`href="#/guides/${entry.slug}"`);
      expect(html, entry.slug).toContain(`data-testid="guide-card-${entry.slug}"`);
      expect(html, `${entry.slug} title`).toContain(esc(entry.en.title));
      expect(html, `${entry.slug} description`).toContain(esc(entry.en.description));
    }
    expect(html.match(/data-testid="guide-card-/g)).toHaveLength(GUIDES.length);
    expect(html).toContain('href="#/"');
  });

  it("renders every article with its sections, FAQ, in-app links and the other guides", () => {
    for (const entry of GUIDES) {
      const html = render(entry.slug);
      expect(html, entry.slug).toContain('data-testid="guides-article"');
      expect(html, entry.slug).toContain(esc(entry.en.title));
      expect(html, entry.slug).not.toContain('data-testid="guides-not-found"');

      entry.en.sections.forEach((section, index) => {
        const id = `guide-${entry.slug}-section-${index + 1}`;
        expect(html, `${entry.slug} section ${index + 1} anchor`).toContain(`id="${id}"`);
        expect(html, `${entry.slug} heading ${index + 1}`).toContain(esc(section.heading));
        for (const link of section.links ?? []) {
          expect(html, `${entry.slug} → ${link.href}`).toContain(`href="${link.href}"`);
          expect(html, `${entry.slug} → ${link.label}`).toContain(esc(link.label));
        }
      });
      // One anchor id per section, and nothing duplicated.
      const anchorIds = html.match(new RegExp(`id="guide-${entry.slug}-section-\\d+"`, "g")) ?? [];
      expect(anchorIds, `${entry.slug} section anchors`).toHaveLength(entry.en.sections.length);

      for (const item of entry.en.faq) {
        expect(html, `${entry.slug} faq q`).toContain(esc(item.q));
        expect(html, `${entry.slug} faq a`).toContain(esc(item.a));
      }

      // The "more guides" list links the other three articles.
      for (const other of GUIDES.filter((item) => item.slug !== entry.slug)) {
        expect(html, `${entry.slug} → ${other.slug}`).toContain(`href="#/guides/${other.slug}"`);
      }
      expect(html, `${entry.slug} back to index`).toContain('href="#/guides"');
      expect(html, `${entry.slug} updated date`).toContain(entry.updated);
    }
  });

  it("renders Chinese article text when the language is zh", () => {
    language = "zh";
    const article = render("pokemon-type-chart-guide");
    const entry = GUIDES.find((item) => item.slug === "pokemon-type-chart-guide")!;
    expect(article).toContain(esc(entry.zh.title));
    expect(article).toContain(esc(entry.zh.sections[0].heading));
    expect(article).not.toContain(esc(entry.en.sections[0].heading));

    const index = render(null);
    expect(index).toContain(esc(entry.zh.title));
    expect(index).not.toContain(esc(entry.en.title));
  });

  it("shows an honest not-found state for an unknown slug instead of an empty article", () => {
    const html = render("no-such-guide");
    expect(html).toContain('data-testid="guides-not-found"');
    expect(html).toContain("guides.notFoundTitle");
    expect(html).toContain("guides.notFoundBody");
    expect(html).toContain('href="#/guides"');
    expect(html).toContain('href="#/"');
    expect(html).not.toContain('data-testid="guides-article"');
  });

  it("treats a missing slug as the index", () => {
    expect(render(null)).toContain('data-testid="guides-index"');
    expect(render("")).toContain('data-testid="guides-index"');
  });
});

/*
 * T106 visual-QA regressions (see t106-visual-qa.md). The scroll reset is an
 * effect and the sticky TOC is pure layout, so these guards read the component
 * and its sheet directly; the real-browser proof lives in the PR evidence.
 */
describe("GuidesPage t106 regressions", () => {
  const source = readFileSync(fileURLToPath(new URL("./GuidesPage.tsx", import.meta.url)), "utf8");
  const css = readFileSync(fileURLToPath(new URL("../styles/guides.css", import.meta.url)), "utf8");

  it("F1: the article grid lets the TOC aside stretch to the whole row height", () => {
    // `items-start` shrank the aside to its content, which left the sticky nav
    // with zero travel. The default (stretch) gives it the full row.
    expect(source).not.toContain("grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]");
    expect(source).toContain('className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem]"');
    expect(source).toContain("sticky top-24");
  });

  it("F2: resets the shell scroller whenever the slug changes", () => {
    expect(source).toMatch(
      /useEffect\(\(\) => \{[\s\S]*?\.app-shell__content[\s\S]*?scrollTop = 0[\s\S]*?\}, \[slug\]\)/,
    );
  });

  it("F3: accent text uses the page token instead of the dark-only text violet", () => {
    // No plain `text-primary` (which resolves to #A47BFF, 3.06:1 on white).
    expect(source).not.toMatch(/\btext-primary\b/);
    expect(source).not.toContain("marker:text-primary");
    expect(source).toContain('text-[color:var(--guide-accent)]');

    const html = render("pokemon-type-chart-guide");
    expect(html).toContain("text-[color:var(--guide-accent)]");
    expect(html).not.toContain("text-primary ");

    // The sheet keeps the legible violet on dark and switches to each theme's
    // own primary on the light palettes and the blue/amber dark ones.
    expect(css).toContain("--guide-accent: var(--color-primary-text)");
    for (const theme of ["light", "daybreak", "solar", "eclipse", "midnight"]) {
      expect(css, theme).toContain(`:root[data-theme="${theme}"] .guides-page`);
    }
  });

  it("F4: chips and back links keep a 44px touch target", () => {
    expect(source).toMatch(/const BACK_LINK =\s*[\s\S]*?min-h-\[44px\]/);
    expect(source).toMatch(/const CHIP_LINK =\s*[\s\S]*?min-h-\[44px\]/);
    const html = render("first-vgc-team");
    // Rendered markup carries the token on the real chip anchors and back link.
    expect(html.match(/class="[^"]*min-h-\[44px\][^"]*"/g)?.length ?? 0).toBeGreaterThan(0);
    expect(html).toMatch(/<a href="#\/team" class="[^"]*min-h-\[44px\]/);
  });
});
