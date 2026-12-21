import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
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
