import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Loader } from "./Loader";
import { RollingNumber, splitRollingDigits } from "./RollingNumber";
import { Switch } from "./Switch";
import { ThemeToggle } from "../theme/ThemeToggle";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({ t: (key: string) => key }),
  };
});

const read = (relativePath: string): string =>
  readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), "utf8");

const css = read("../styles/interactions.css");
const RAW_COLOUR = /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Switch", () => {
  it("renders an accessible checked switch with a linked label and description", () => {
    const html = renderToStaticMarkup(
      createElement(Switch, {
        checked: true,
        onChange: () => undefined,
        label: "Show Tera type",
        description: "Show the Tera crown in builder",
        tone: "var(--color-accent)",
      })
    );
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('class="switch"');
    expect(html).toContain("switch__track");
    expect(html).toContain("switch__knob");
    expect(html).toContain("Show Tera type");
    expect(html).toContain("Show the Tera crown in builder");
    expect(html).toContain("--switch-on:var(--color-accent)");
    expect(html).toMatch(/aria-labelledby="[^"]+-label"/);
    expect(html).toMatch(/aria-describedby="[^"]+-description"/);
  });

  it("renders the row and small variants and honours disabled", () => {
    const html = renderToStaticMarkup(
      createElement(Switch, {
        checked: false,
        onChange: () => undefined,
        label: "Pre-Fairy type chart",
        row: true,
        size: "sm",
        disabled: true,
      })
    );
    expect(html).toContain("switch switch--row switch--sm");
    expect(html).toContain('aria-checked="false"');
    expect(html).toContain("disabled");
    expect(html).not.toContain("switch__description");
  });
});

describe("Loader", () => {
  it("renders the Poké Ball loader for inline waits", () => {
    const html = renderToStaticMarkup(createElement(Loader, { size: "sm", label: "Loading team" }));
    expect(html).toContain('role="status"');
    expect(html).toContain("loader loader--sm");
    expect(html).toContain("loader__ball");
    expect(html).not.toContain("loader--scene");
    expect(html).not.toContain("mascot");
    expect(html).toContain("Loading team");
  });

  it("renders the Ditto scene for every named region", () => {
    for (const scene of ["capture", "battle", "pokedex", "think", "search"] as const) {
      const html = renderToStaticMarkup(createElement(Loader, { scene, size: "lg", aside: "Almost there" }));
      expect(html, scene).toContain("loader loader--scene loader--lg");
      expect(html, scene).toContain("loader__mascot");
      expect(html, scene).toContain("mascot");
      expect(html, scene).toContain("Almost there");
    }
  });

  it("supports a block-level region with extra content", () => {
    const html = renderToStaticMarkup(
      createElement(Loader, {
        scene: "pokedex",
        block: true,
        label: "Loading Pokédex",
        children: createElement("span", null, "Extra"),
      })
    );
    expect(html).toContain("loader-block");
    expect(html).toContain("loader__extra");
    expect(html).toContain("Extra");
  });
});

describe("RollingNumber", () => {
  it("keys digits from the right while keeping punctuation stable", () => {
    expect(splitRollingDigits("1,025")).toEqual([
      { kind: "digit", digit: 1, key: "d4" },
      { kind: "text", text: ",", key: "s3" },
      { kind: "digit", digit: 0, key: "d2" },
      { kind: "digit", digit: 2, key: "d1" },
      { kind: "digit", digit: 5, key: "d0" },
    ]);
    expect(splitRollingDigits("100%")).toHaveLength(4);
  });

  it("renders a screen-reader value, one ten-digit strip per digit and a format hook", () => {
    const html = renderToStaticMarkup(
      createElement(RollingNumber, {
        value: 1025,
        format: (value: number) => value.toLocaleString("en-US"),
      })
    );
    expect(html).toContain("rolling-number__sr");
    expect(html).toContain(">1,025<");
    expect(html.match(/rolling-number__digit/g)).toHaveLength(4);
    expect(html.match(/rolling-number__char/g)).toHaveLength(1);
    expect(html).toContain("--digit:1");
    expect(html).toContain("--digit:0");
    // Four digit columns, each a ten-step strip (plain spans inside the strip).
    expect(html.match(/<span>\d<\/span>/g)).toHaveLength(40);
  });
});

describe("ThemeToggle", () => {
  it("gives each toggle a unique clip id and clips only the disc", () => {
    const html = renderToStaticMarkup(
      createElement("div", null, createElement(ThemeToggle), createElement(ThemeToggle))
    );
    const ids = Array.from(html.matchAll(/<clipPath id="([^"]+)"/g), (match) => match[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(html).toContain(`clip-path="url(#${id})"`);
    // The rays group sits after the disc clip group, so the dark mode can
    // shrink it to a point instead of inheriting the moon bite.
    const discClipEnd = html.indexOf("</g>", html.indexOf("theme-toggle__disc"));
    const raysStart = html.indexOf("theme-toggle__rays");
    expect(discClipEnd).toBeGreaterThan(0);
    expect(raysStart).toBeGreaterThan(discClipEnd);
  });
});

describe("primitive CSS contract", () => {
  it("uses tokens only, with no raw colour values", () => {
    expect(css).not.toMatch(RAW_COLOUR);
  });

  it("keeps the reference motion and reduced-motion fallback", () => {
    for (const token of [
      "--duration-glide",
      "--duration-fast",
      "--duration-slow",
      "--ease-glide",
      "--ease-out-expo",
      "--ease-smooth",
    ]) {
      expect(css, token).toContain(token);
    }
    expect(css).toContain("@keyframes capture-wobble");
    expect(css).toContain("--switch-stretch: calc(var(--switch-knob) * 0.3)");
    expect(css).toContain(".toast-item.is-entering");
    expect(css).toContain(".toast-item.is-leaving");
    expect(css).toContain(".confirm-scrim.is-exiting");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain("--ring-focus");
  });

  it("uses the shared design tokens for spacing, radii and surfaces", () => {
    for (const token of [
      "--space-2_5",
      "--space-3_5",
      "--radius-lg",
      "--radius-full",
      "--color-surface-raised",
      "--color-danger",
      "--elevation-4",
      "--z-tooltip",
      "--z-modal",
      "--scrim",
    ]) {
      expect(css, token).toContain(token);
    }
  });

  it("keeps focus-visible rings on every interactive primitive", () => {
    expect(css).toContain(".switch:focus-visible .switch__track");
    expect(css).toContain(".toast__action:focus-visible");
    expect(css).toContain(".toast__close:focus-visible");
    expect(css).toContain(".confirm-btn:focus-visible");
  });
});
