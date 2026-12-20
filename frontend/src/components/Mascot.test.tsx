import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Mascot, MascotTip, type MascotMood } from "./Mascot";

const MOODS: MascotMood[] = ["idle", "happy", "think", "celebrate"];

function render(mood?: MascotMood, size?: number, className?: string): string {
  const props: Record<string, unknown> = {};
  if (mood !== undefined) props.mood = mood;
  if (size !== undefined) props.size = size;
  if (className !== undefined) props.className = className;
  return renderToStaticMarkup(createElement(Mascot, props));
}

/** The body artwork: from the first path up to (excluding) the eyes group. */
function bodyOf(svg: string): string {
  return svg.slice(svg.indexOf("<path"), svg.indexOf('<g class="mascot-eyes">'));
}

function eyesOf(svg: string): string {
  const start = svg.indexOf('<g class="mascot-eyes">');
  const end = svg.indexOf("</g>", start);
  return svg.slice(start, end);
}

function faceOf(svg: string): string {
  // The mouth is everything after the closing </g> of the eyes group.
  return svg.slice(svg.indexOf("</g>") + 4);
}

describe("Mascot", () => {
  it("renders an accessible 48px SVG by default", () => {
    const svg = render();
    expect(svg).toContain('<svg class="mascot"');
    expect(svg).toContain('width="48"');
    expect(svg).toContain('height="48"');
    expect(svg).toContain('viewBox="0 0 100 100"');
    expect(svg).toContain('role="img"');
    expect(svg).toContain('aria-label="Ditto mascot"');
    // Default mood is idle and never the celebrate variant.
    expect(svg).not.toContain("mascot--celebrate");
    expect(eyesOf(svg)).toContain("<ellipse");
  });

  it("scales width and height together with size", () => {
    for (const size of [24, 40, 84, 92, 160]) {
      const svg = render("idle", size);
      expect(svg, `size ${size}`).toContain(`width="${size}"`);
      expect(svg, `size ${size}`).toContain(`height="${size}"`);
      // The viewBox is fixed so the mascot scales without distortion.
      expect(svg).toContain('viewBox="0 0 100 100"');
    }
  });

  it("appends a custom className while keeping the base class", () => {
    expect(render("idle", 48, "ob-mascot")).toContain('class="mascot ob-mascot"');
    expect(render("celebrate", 48, "ob-mascot")).toContain('class="mascot mascot--celebrate ob-mascot"');
  });

  it("only celebrate adds the animation class", () => {
    for (const mood of MOODS) {
      const svg = render(mood);
      if (mood === "celebrate") expect(svg).toContain("mascot--celebrate");
      else expect(svg, mood).not.toContain("mascot--celebrate");
      expect(svg).toContain('class="mascot');
    }
  });

  it("changes only the face across moods, never the body", () => {
    const bodies = MOODS.map((mood) => bodyOf(render(mood)));
    for (let i = 1; i < bodies.length; i++) {
      expect(bodies[i], `${MOODS[i]} vs ${MOODS[0]}`).toBe(bodies[0]);
    }
    // Sanity: the body really is the blob artwork, not an empty prefix.
    expect(bodies[0]).toContain('fill="#F291BE"');
    expect(bodies[0]).toContain('fill="#DA6B9F"');
  });

  it("maps each mood to its own eyes and mouth", () => {
    const eyes = Object.fromEntries(MOODS.map((m) => [m, eyesOf(render(m))]));
    const faces = Object.fromEntries(MOODS.map((m) => [m, faceOf(render(m))]));

    // idle: two small dot-like ellipses, thin curved smile.
    expect(eyes.idle.match(/<ellipse/g)).toHaveLength(2);
    expect(eyes.idle).toContain('cy="46"');
    expect(eyes.idle).not.toContain("<circle");
    expect(faces.idle).toContain('d="M41 61 q9 5 18 0"');

    // think: two round dot eyes and a small round mouth.
    expect(eyes.think.match(/<circle/g)).toHaveLength(2);
    expect(eyes.think).not.toContain("<ellipse");
    expect(faces.think).toContain('<ellipse cx="50" cy="63" rx="3" ry="3.6"');

    // happy and celebrate keep Ditto's small dot eyes …
    expect(eyes.happy.match(/<ellipse/g)).toHaveLength(2);
    expect(eyes.celebrate).toBe(eyes.happy);
    expect(eyes.happy).not.toContain("<path");
    // … while the mouth carries the mood, with celebrate getting the wider grin.
    expect(faces.happy).toContain('d="M39 60 q11 8 22 0"');
    expect(faces.celebrate).toContain('d="M36 62 q14 13 28 0"');
    expect(faces.celebrate).not.toBe(faces.happy);

    // All four faces are visually distinct from one another.
    const pairs: [MascotMood, MascotMood][] = [
      ["idle", "happy"],
      ["idle", "think"],
      ["idle", "celebrate"],
      ["happy", "think"],
      ["happy", "celebrate"],
      ["think", "celebrate"],
    ];
    for (const [a, b] of pairs) {
      expect(`${eyes[a]}${faces[a]}`, `${a} vs ${b}`).not.toBe(`${eyes[b]}${faces[b]}`);
    }
  });
});

describe("MascotTip", () => {
  it("renders the tip text next to a default 40px mascot", () => {
    const html = renderToStaticMarkup(createElement(MascotTip, { children: "Pick a starter!" }));
    expect(html).toContain('class="mascot-tip"');
    expect(html).toContain("<span>Pick a starter!</span>");
    expect(html).toContain('width="40"');
    expect(html).toContain('height="40"');
  });

  it("forwards mood and size to the mascot", () => {
    const html = renderToStaticMarkup(
      createElement(MascotTip, { mood: "celebrate", size: 64, children: "Nice battle!" })
    );
    expect(html).toContain('width="64"');
    expect(html).toContain('height="64"');
    expect(html).toContain("mascot--celebrate");
    expect(html).toContain("<span>Nice battle!</span>");
  });
});
