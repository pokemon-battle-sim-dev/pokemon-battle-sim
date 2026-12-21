import { typeColor } from "../../utils/typeColors";
import { TIER_COLORS, TIER_IDS, type TierId } from "./tierListModel";

export interface PosterEntry {
  key: string;
  name: string;
  types: readonly string[];
}

export interface TierListPosterData {
  title: string;
  subtitle: string;
  meta: string;
  footer: string;
  emptyLabel: string;
  rows: Record<TierId, PosterEntry[]>;
}

export interface PosterRenderOptions {
  createCanvas?: (width: number, height: number) => HTMLCanvasElement;
}

const POSTER_WIDTH = 1200;
const PAD_X = 56;
const HEADER_HEIGHT = 206;
const ROW_GAP = 14;
const LABEL_WIDTH = 156;
const LABEL_GAP = 18;
const ROW_PAD_X = 22;
const ROW_PAD_Y = 22;
const CHIP_HEIGHT = 42;
const CHIP_GAP_X = 10;
const CHIP_GAP_Y = 10;
const CHIP_TEXT_SIZE = 18;
const MIN_ROW_HEIGHT = 100;
const FOOTER_SPACE = 88;

const DISPLAY_FONT = '"Space Grotesk", "Segoe UI", system-ui, sans-serif';
const BODY_FONT = '"Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif';

interface LaidOutChip {
  entry: PosterEntry;
  width: number;
}

interface LaidOutRow {
  tier: TierId;
  height: number;
  lines: LaidOutChip[][];
}

function createBrowserCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function fillRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  color: string
): void {
  roundedRect(ctx, x, y, width, height, radius);
  ctx.fillStyle = color;
  ctx.fill();
}

function chipMetrics(entry: PosterEntry, ctx: CanvasRenderingContext2D): LaidOutChip {
  ctx.font = `600 ${CHIP_TEXT_SIZE}px ${BODY_FONT}`;
  const nameWidth = ctx.measureText(entry.name).width;
  const dotCount = Math.min(entry.types.length, 2);
  const dotsWidth = dotCount > 0 ? dotCount * 20 + 10 : 0;
  return {
    entry,
    width: Math.ceil(14 + nameWidth + dotsWidth + 14),
  };
}

function layoutRows(
  data: TierListPosterData,
  ctx: CanvasRenderingContext2D
): LaidOutRow[] {
  const contentWidth = POSTER_WIDTH - PAD_X * 2 - LABEL_WIDTH - LABEL_GAP - ROW_PAD_X * 2;
  return TIER_IDS.map((tier) => {
    const entries = data.rows[tier];
    if (entries.length === 0) {
      return { tier, height: MIN_ROW_HEIGHT, lines: [] };
    }
    const lines: LaidOutChip[][] = [];
    let current: LaidOutChip[] = [];
    let currentWidth = 0;
    for (const entry of entries) {
      const chip = chipMetrics(entry, ctx);
      const nextWidth =
        current.length === 0 ? chip.width : currentWidth + CHIP_GAP_X + chip.width;
      if (current.length > 0 && nextWidth > contentWidth) {
        lines.push(current);
        current = [chip];
        currentWidth = chip.width;
      } else {
        current.push(chip);
        currentWidth = nextWidth;
      }
    }
    if (current.length > 0) lines.push(current);
    const height = Math.max(
      MIN_ROW_HEIGHT,
      ROW_PAD_Y * 2 + lines.length * CHIP_HEIGHT + (lines.length - 1) * CHIP_GAP_Y
    );
    return { tier, height, lines };
  });
}

/**
 * Render a complete, self-contained tier list poster onto a canvas. The
 * `createCanvas` hook keeps this function usable in non-DOM tests; in the
 * browser it defaults to `document.createElement("canvas")`.
 */
export function renderTierListPoster(
  data: TierListPosterData,
  options: PosterRenderOptions = {}
): HTMLCanvasElement {
  const makeCanvas = options.createCanvas ?? createBrowserCanvas;
  const canvas = makeCanvas(POSTER_WIDTH, 320);
  let ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context is unavailable");

  // First pass: measure every row at its final width before sizing the canvas.
  const laidOutRows = layoutRows(data, ctx);
  const rowsHeight =
    laidOutRows.reduce((total, row) => total + row.height, 0) +
    ROW_GAP * (laidOutRows.length - 1);
  const rowsTop = HEADER_HEIGHT;
  const rowsBottom = rowsTop + rowsHeight;
  const totalHeight = rowsBottom + FOOTER_SPACE;

  canvas.width = POSTER_WIDTH;
  canvas.height = totalHeight;
  ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context is unavailable");
  ctx.textBaseline = "middle";

  // Background and soft ambient glow.
  ctx.fillStyle = "#110b23";
  ctx.fillRect(0, 0, POSTER_WIDTH, totalHeight);
  ctx.save();
  ctx.globalAlpha = 0.24;
  ctx.fillStyle = "#6d49ff";
  ctx.beginPath();
  ctx.arc(POSTER_WIDTH - 70, 10, 250, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#16b8a6";
  ctx.beginPath();
  ctx.arc(POSTER_WIDTH - 310, -50, 170, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Header.
  ctx.fillStyle = "#c3b2ff";
  ctx.font = `700 14px ${BODY_FONT}`;
  ctx.fillText("POKÉMON TIER LIST", PAD_X, 38);

  ctx.fillStyle = "#f7f4ff";
  ctx.font = `800 54px ${DISPLAY_FONT}`;
  ctx.fillText(data.title, PAD_X, 92, POSTER_WIDTH - PAD_X * 2 - 130);

  ctx.fillStyle = "#c9c1df";
  ctx.font = `500 20px ${BODY_FONT}`;
  ctx.fillText(data.subtitle, PAD_X, 140, POSTER_WIDTH - PAD_X * 2 - 130);

  ctx.fillStyle = "#9e93bd";
  ctx.font = `500 15px ${BODY_FONT}`;
  ctx.fillText(data.meta, PAD_X, 175, POSTER_WIDTH - PAD_X * 2 - 130);

  // Small tier-swatch emblem at the top right.
  const emblemX = POSTER_WIDTH - PAD_X - 72;
  const emblemY = 38;
  fillRoundedRect(ctx, emblemX, emblemY, 72, 72, 18, "rgba(34, 24, 66, 0.92)");
  TIER_IDS.forEach((tier, index) => {
    fillRoundedRect(
      ctx,
      emblemX + 14 + index * 10,
      emblemY + 22 + (index % 2) * 14,
      7,
      32,
      3.5,
      TIER_COLORS[tier]
    );
  });

  // Tier rows.
  let cursorY = rowsTop;
  const rowX = PAD_X;
  const rowWidth = POSTER_WIDTH - PAD_X * 2;
  const contentX = rowX + LABEL_WIDTH + LABEL_GAP + ROW_PAD_X;
  for (const row of laidOutRows) {
    fillRoundedRect(ctx, rowX, cursorY, rowWidth, row.height, 22, "#1b1334");
    fillRoundedRect(ctx, rowX, cursorY, LABEL_WIDTH, row.height, 22, TIER_COLORS[row.tier]);

    ctx.fillStyle = "#ffffff";
    ctx.font = `800 64px ${DISPLAY_FONT}`;
    ctx.textAlign = "center";
    ctx.fillText(row.tier, rowX + LABEL_WIDTH / 2, cursorY + row.height / 2 + 3);
    ctx.textAlign = "left";

    if (row.lines.length === 0) {
      ctx.fillStyle = "#9b90b8";
      ctx.font = `italic 500 18px ${BODY_FONT}`;
      ctx.fillText(data.emptyLabel, contentX, cursorY + row.height / 2);
    } else {
      row.lines.forEach((line, lineIndex) => {
        let chipX = contentX;
        const chipY =
          cursorY + ROW_PAD_Y + lineIndex * (CHIP_HEIGHT + CHIP_GAP_Y);
        for (const chip of line) {
          fillRoundedRect(
            ctx,
            chipX,
            chipY,
            chip.width,
            CHIP_HEIGHT,
            12,
            "#2a2050"
          );
          ctx.fillStyle = "#f7f4ff";
          ctx.font = `600 ${CHIP_TEXT_SIZE}px ${BODY_FONT}`;
          ctx.fillText(
            chip.entry.name,
            chipX + 14,
            chipY + CHIP_HEIGHT / 2 + 1
          );
          const nameWidth = ctx.measureText(chip.entry.name).width;
          chip.entry.types.slice(0, 2).forEach((type, typeIndex) => {
            ctx.beginPath();
            ctx.fillStyle = typeColor(type);
            ctx.arc(
              chipX + 14 + nameWidth + 20 + typeIndex * 20,
              chipY + CHIP_HEIGHT / 2,
              6,
              0,
              Math.PI * 2
            );
            ctx.fill();
          });
          chipX += chip.width + CHIP_GAP_X;
        }
      });
    }
    cursorY += row.height + ROW_GAP;
  }

  // Footer divider, note, and brand mark.
  ctx.fillStyle = "#2c234b";
  ctx.fillRect(PAD_X, rowsBottom + 28, POSTER_WIDTH - PAD_X * 2, 1);
  ctx.fillStyle = "#a79cc2";
  ctx.font = `500 16px ${BODY_FONT}`;
  ctx.fillText(data.footer, PAD_X, rowsBottom + 58, POSTER_WIDTH - PAD_X * 2 - 250);
  ctx.textAlign = "right";
  ctx.fillStyle = "#7f739f";
  ctx.font = `700 14px ${BODY_FONT}`;
  ctx.fillText("POKÉMON BATTLE SIMULATOR", POSTER_WIDTH - PAD_X, rowsBottom + 58);
  ctx.textAlign = "left";

  return canvas;
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("The browser could not encode the poster as PNG"));
    }, "image/png");
  });
}

export async function downloadPosterPng(
  canvas: HTMLCanvasElement,
  filename: string
): Promise<void> {
  const blob = await canvasToPngBlob(canvas);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
