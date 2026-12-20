// Pure plain-text formatter for sharing a Daily Challenge result.
//
// The component resolves the localized templates from i18n and hands them to
// this helper. Keeping the composition pure makes the share template testable
// without touching the Web Share or Clipboard APIs.

export interface DailyShareCopy {
  header: string;
  win: string;
  loss: string;
  timeout: string;
  tier: string;
  team: string;
  streak: string;
  teamSeparator: string;
  unknownTeam: string;
}

export interface DailyShareTextInput {
  copy: DailyShareCopy;
  /** Local calendar day key (YYYY-MM-DD) used by the Daily Challenge. */
  date: string;
  won: boolean;
  timedOut: boolean;
  turns: number;
  tierName: string;
  tierId: string;
  teamNames: readonly string[];
  streak: number;
  url: string;
}

function interpolate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(vars[key] ?? ""));
}

/**
 * Build the result summary shared from the Daily Settlement card:
 *
 *   <header>
 *   <date> · <tier> · <win/loss + turns>
 *   Team: <team used> · Streak: <current streak>
 *   <canonical daily challenge url>
 *
 * The result line uses the timeout wording when a loss ended at the turn limit,
 * and team names are trimmed, filtered and joined with the locale's separator.
 */
export function formatDailyShareText(input: DailyShareTextInput): string {
  const { copy } = input;
  const resultTemplate = input.won ? copy.win : input.timedOut ? copy.timeout : copy.loss;
  const result = interpolate(resultTemplate, { turns: input.turns });
  const tier = interpolate(copy.tier, { name: input.tierName, id: input.tierId });
  const teamNames = input.teamNames.map((name) => name.trim()).filter(Boolean);
  const team = teamNames.length > 0 ? teamNames.join(copy.teamSeparator) : copy.unknownTeam;

  return [
    copy.header,
    `${input.date} · ${tier} · ${result}`,
    `${interpolate(copy.team, { team })} · ${interpolate(copy.streak, { streak: input.streak })}`,
    input.url,
  ].join("\n");
}
