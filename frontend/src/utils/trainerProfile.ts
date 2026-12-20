// Pure RPG trainer progression, customizable profile presets, and Showdown export helpers.

import type { BattleHistoryRecord, PublicAccountProfile, SavedTeamRecord } from "../data/accountStore";
import { titleCase } from "./format";

export interface BannerPreset {
  id: string;
  label: string;
  gradient: string;
}

export const BANNER_PRESETS: BannerPreset[] = [
  { id: "ocean", label: "Cerulean Ocean", gradient: "linear-gradient(135deg, #0ea5e9 0%, #1e3a8a 100%)" },
  { id: "crimson", label: "Cinnabar Crimson", gradient: "linear-gradient(135deg, #ef4444 0%, #7f1d1d 100%)" },
  { id: "emerald", label: "Viridian Emerald", gradient: "linear-gradient(135deg, #10b981 0%, #064e3b 100%)" },
  { id: "solar", label: "Vermilion Solar", gradient: "linear-gradient(135deg, #f59e0b 0%, #9a3412 100%)" },
  { id: "violet", label: "Lavender Violet", gradient: "linear-gradient(135deg, #8b5cf6 0%, #312e81 100%)" },
  { id: "slate", label: "Indigo Steel", gradient: "linear-gradient(135deg, #64748b 0%, #0f172a 100%)" },
];

export function getBannerGradient(bannerColor?: string): string {
  return BANNER_PRESETS.find((b) => b.id === bannerColor)?.gradient ?? BANNER_PRESETS[0].gradient;
}

export interface TrainerTitle {
  id: string;
  nameEn: string;
  nameZh: string;
  descEn: string;
  descZh: string;
  tone: "slate" | "blue" | "emerald" | "gold" | "violet" | "crimson";
  pointsRequired: number;
  check: (s: { wins: number; points: number; mctsWins: number }) => boolean;
}

export const TRAINER_TITLES: TrainerTitle[] = [
  {
    id: "rookie",
    nameEn: "Rookie Trainer",
    nameZh: "新手训练家",
    descEn: "Default starting rank",
    descZh: "默认初始头衔",
    tone: "slate",
    pointsRequired: 0,
    check: () => true,
  },
  {
    id: "challenger",
    nameEn: "Kanto Challenger",
    nameZh: "关都挑战者",
    descEn: "Win 1 battle",
    descZh: "赢得 1 场对战",
    tone: "blue",
    pointsRequired: 15,
    check: (s) => s.wins >= 1,
  },
  {
    id: "contender",
    nameEn: "Gym Contender",
    nameZh: "道馆挑战者",
    descEn: "Win 3 battles or earn 50 pts",
    descZh: "赢得 3 场或累计 50 积分",
    tone: "emerald",
    pointsRequired: 50,
    check: (s) => s.wins >= 3 || s.points >= 50,
  },
  {
    id: "strategist",
    nameEn: "Elite Strategist",
    nameZh: "精英战术家",
    descEn: "Win 5 battles or earn 100 pts",
    descZh: "赢得 5 场或累计 100 积分",
    tone: "violet",
    pointsRequired: 100,
    check: (s) => s.wins >= 5 || s.points >= 100,
  },
  {
    id: "tactician",
    nameEn: "MCTS Tactician",
    nameZh: "MCTS 策士",
    descEn: "Defeat the MCTS AI",
    descZh: "击败 MCTS 难度 AI",
    tone: "crimson",
    pointsRequired: 25,
    check: (s) => s.mctsWins >= 1,
  },
  {
    id: "champion",
    nameEn: "Indigo Champion",
    nameZh: "石英冠军",
    descEn: "Win 10 battles or earn 250 pts",
    descZh: "赢得 10 场或累计 250 积分",
    tone: "gold",
    pointsRequired: 250,
    check: (s) => s.wins >= 10 || s.points >= 250,
  },
];

export function computeBattlePoints(record: Pick<BattleHistoryRecord, "winner" | "mode" | "aiDifficulty">): number {
  if (record.winner === "draw") return 8;
  if (record.winner !== "player") return 2;
  if (record.mode === "online") return 25;
  const diff = (record.aiDifficulty ?? "normal").toLowerCase();
  if (diff === "mcts") return 25;
  if (diff === "expert" || diff === "hard") return 20;
  return 15;
}

export interface TrainerStats {
  totalBattles: number;
  wins: number;
  losses: number;
  draws: number;
  winRate: number;
  points: number;
  mctsWins: number;
  unlockedTitles: TrainerTitle[];
  activeTitle: TrainerTitle;
  nextTitle: TrainerTitle | null;
  progressPct: number;
}

export function computeTrainerStats(profile: PublicAccountProfile | null): TrainerStats {
  const history = profile?.battleHistory ?? [];
  let wins = 0;
  let losses = 0;
  let draws = 0;
  let points = 0;
  let mctsWins = 0;

  for (const h of history) {
    points += computeBattlePoints(h);
    if (h.winner === "player") {
      wins += 1;
      if ((h.aiDifficulty ?? "").toLowerCase() === "mcts") mctsWins += 1;
    } else if (h.winner === "opponent") {
      losses += 1;
    } else {
      draws += 1;
    }
  }

  const totalBattles = history.length;
  const winRate = totalBattles > 0 ? Math.round((wins / totalBattles) * 100) : 0;
  const unlockedTitles = TRAINER_TITLES.filter((t) => t.check({ wins, points, mctsWins }));
  const activeTitle =
    unlockedTitles.find((t) => t.id === profile?.equippedTitle) ??
    unlockedTitles[unlockedTitles.length - 1] ??
    TRAINER_TITLES[0];

  const lockedPointsTitles = TRAINER_TITLES.filter(
    (t) => t.id !== "tactician" && !unlockedTitles.some((u) => u.id === t.id)
  );
  const nextTitle = lockedPointsTitles[0] ?? null;
  const prevReq = activeTitle.id === "tactician" ? 0 : activeTitle.pointsRequired;
  const progressPct = nextTitle
    ? Math.max(0, Math.min(100, Math.round(((points - prevReq) / Math.max(1, nextTitle.pointsRequired - prevReq)) * 100)))
    : 100;

  return {
    totalBattles,
    wins,
    losses,
    draws,
    winRate,
    points,
    mctsWins,
    unlockedTitles,
    activeTitle,
    nextTitle,
    progressPct,
  };
}

// The team builder stores its own nature presets ("offense (+Atk, -Def)", ...),
// which are not Showdown nature names. Map each preset to the legal nature with
// the same stat modifiers so an exported set behaves identically when imported:
//   neutral               -> Hardy  (no stat changes)
//   offense (+Atk, -Def)  -> Lonely (+Atk, -Def)
//   defense (+Def, -SpA)  -> Impish (+Def, -SpA)
//   speed (+Spe, -SpD)    -> Naive  (+Spe, -SpD)
//   special (+SpA, -Atk)  -> Modest (+SpA, -Atk)
const SHOWDOWN_NATURE_BY_PRESET: Record<string, string> = {
  neutral: "Hardy",
  offense: "Lonely",
  "offense (+atk, -def)": "Lonely",
  defense: "Impish",
  "defense (+def, -spa)": "Impish",
  speed: "Naive",
  "speed (+spe, -spd)": "Naive",
  special: "Modest",
  "special (+spa, -atk)": "Modest",
};

// All 25 legal Showdown natures; used to preserve already-valid legacy values
// such as "timid (+Spe, -Atk)" or "hardy" instead of flattening them to Hardy.
const SHOWDOWN_NATURES = [
  "Hardy", "Lonely", "Brave", "Adamant", "Naughty",
  "Bold", "Docile", "Relaxed", "Impish", "Lax",
  "Timid", "Hasty", "Serious", "Jolly", "Naive",
  "Modest", "Mild", "Quiet", "Bashful", "Rash",
  "Calm", "Gentle", "Sassy", "Careful", "Quirky",
];

const SHOWDOWN_NATURE_NAMES = new Set(SHOWDOWN_NATURES.map((name) => name.toLowerCase()));

function toShowdownNature(nature: string | null | undefined): string {
  const key = (nature ?? "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\s*\(\s*/g, " (")
    .replace(/\s*\)/g, ")")
    .replace(/\s*,\s*/g, ", ")
    .trim();
  if (!key) return "Hardy";
  const mapped = SHOWDOWN_NATURE_BY_PRESET[key];
  if (mapped) return mapped;
  // Legacy/custom records may already hold a legal nature name, optionally with
  // the builder's stat annotation. Keep that nature; anything unrecognised
  // falls back to the neutral nature rather than emitting an illegal line.
  const firstWord = key.split(" ")[0];
  return SHOWDOWN_NATURE_NAMES.has(firstWord) ? titleCase(firstWord) : "Hardy";
}

export function formatTeamShowdown(team: SavedTeamRecord): string {
  return team.entries
    .map((entry) => {
      const p = entry.pokemon;
      const head = p.nickname ? `${p.nickname} (${titleCase(p.name)})` : titleCase(p.name);
      // No EV/IV lines are emitted: the builder only stores normalised stats and
      // never records EV/IV spreads, so any values here would be fabricated.
      const lines = [
        head,
        `Ability: ${titleCase(p.ability)}`,
        `Level: ${p.level}`,
        `${toShowdownNature(p.nature)} Nature`,
        ...p.moves.slice(0, 4).map((m) => `- ${titleCase(m.name)}`),
      ];
      return lines.join("\n");
    })
    .join("\n\n");
}
