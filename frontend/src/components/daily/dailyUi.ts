import {
  DAILY_SEASON_RANKS,
  DAILY_STREAK_MILESTONES,
  DAILY_TIER_FIRST_CLEAR_BADGES,
  DAILY_TIER_ORDER,
  type DailyBossTier,
  type DailyTierId,
} from "../../utils/dailyChallengeConstants";
import type { DailyCopy } from "../../utils/dailyCopy";

export function isZh(lang: string | undefined): boolean {
  return Boolean(lang && lang.toLowerCase().startsWith("zh"));
}

export function formatDateLabel(dayKey: string, lang: string | undefined): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  const date = new Date(y, (m ?? 1) - 1, d ?? 1);
  return date.toLocaleDateString(isZh(lang) ? "zh-CN" : "en-US", {
    month: "short",
    day: "numeric",
    weekday: "short",
  });
}

export function dayUnit(count: number, lang: string | undefined): string {
  if (isZh(lang)) return "天";
  return count === 1 ? "day" : "days";
}

export function tierLabel(tier: DailyBossTier, copy: DailyCopy): string {
  return copy.tiers[tier.id].title;
}

export function tierShortLabel(tier: DailyBossTier, lang: string | undefined): string {
  return isZh(lang) ? tier.name : tier.nameEn;
}

export function rankName(rankId: string, lang: string | undefined): string {
  const rank = DAILY_SEASON_RANKS.find((item) => item.id === rankId);
  if (!rank) return rankId;
  if (isZh(lang)) return rank.name;
  const names: Record<string, string> = {
    bronze: "Bronze",
    silver: "Silver",
    gold: "Gold",
    platinum: "Platinum",
    diamond: "Diamond",
  };
  return names[rank.id] ?? rank.name;
}

export function rankColorClass(rankId: string): string {
  switch (rankId) {
    case "silver":
      return "border-border-strong bg-surface-raised text-fg";
    case "gold":
      return "border-warning/40 bg-warning/10 text-warning";
    case "platinum":
      return "border-info/40 bg-info/10 text-info";
    case "diamond":
      return "border-primary/40 bg-primary/15 text-primary";
    default:
      return "border-accent/30 bg-accent/10 text-accent";
  }
}

export function clearBadgeForTier(tierId: DailyTierId): { id: string; name: string } {
  const badge = DAILY_TIER_FIRST_CLEAR_BADGES[tierId];
  return { id: badge.badgeId, name: badge.badgeName };
}

// The numeric/spec constants keep their canonical Chinese badge and title names.
// English UI copy is mapped here by stable id so changing locale never changes data.
const EN_TIER_BADGES: Record<DailyTierId, string> = {
  T0: "Rookie Badge",
  T1: "Gym Badge",
  T2: "Elite Badge",
  T3: "Elite Four Badge",
  T4: "Champion Badge",
  T5: "Master Badge",
};

const EN_STREAK_BADGES: Record<string, string> = {
  "daily-streak-3": "Comet Bronze",
  "daily-streak-7": "Comet Silver",
  "daily-streak-14": "Comet Gold",
  "daily-streak-30": "Comet Starlight",
  "daily-streak-60": "Comet Hall",
  "daily-streak-100": "Comet Legend",
};

const EN_TITLES: Record<string, string> = {
  "daily-title-3": "Finding Your Rhythm",
  "daily-title-7": "Seven-Day Streak",
  "daily-title-14": "Half-Month Unbroken",
  "daily-title-30": "Daily Challenge Master",
  "daily-title-60": "Hall of Fame Trainer",
  "daily-title-100": "Hundred-Day Devotion",
};

export function badgeName(badgeId: string, lang: string | undefined): string {
  if (!isZh(lang)) {
    const tierEntry = DAILY_TIER_ORDER.find(
      (id) => DAILY_TIER_FIRST_CLEAR_BADGES[id].badgeId === badgeId
    );
    if (tierEntry) return EN_TIER_BADGES[tierEntry];
    if (EN_STREAK_BADGES[badgeId]) return EN_STREAK_BADGES[badgeId];
    return badgeId.replace(/^daily-/, "").replace(/-/g, " ");
  }
  const streak = DAILY_STREAK_MILESTONES.find((item) => item.badgeId === badgeId);
  if (streak) return streak.badgeName;
  const clear = DAILY_TIER_ORDER.map((id) => DAILY_TIER_FIRST_CLEAR_BADGES[id]).find(
    (item) => item.badgeId === badgeId
  );
  if (clear) return clear.badgeName;
  // Unknown persisted ids are still shown rather than silently dropped.
  return isZh(lang) ? badgeId : badgeId.replace(/^daily-/, "").replace(/-/g, " ");
}

export function titleName(titleId: string, lang: string | undefined): string {
  if (!isZh(lang)) return EN_TITLES[titleId] ?? titleId.replace(/^daily-/, "").replace(/-/g, " ");
  const streak = DAILY_STREAK_MILESTONES.find((item) => item.titleId === titleId);
  if (streak) return streak.titleName;
  return isZh(lang) ? titleId : titleId.replace(/^daily-/, "").replace(/-/g, " ");
}

export function tierBadgeName(tierId: DailyTierId, lang: string | undefined): string {
  return isZh(lang) ? DAILY_TIER_FIRST_CLEAR_BADGES[tierId].badgeName : EN_TIER_BADGES[tierId];
}

export function nextRankOf(rankId: string): { id: string; name: string; minSeasonCp: number } | null {
  const index = DAILY_SEASON_RANKS.findIndex((item) => item.id === rankId);
  if (index < 0 || index >= DAILY_SEASON_RANKS.length - 1) return null;
  const next = DAILY_SEASON_RANKS[index + 1];
  return { id: next.id, name: next.name, minSeasonCp: next.minSeasonCp };
}
