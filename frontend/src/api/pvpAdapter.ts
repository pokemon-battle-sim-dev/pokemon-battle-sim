import type { BattleEvent, BattleStateResponse, TeamEntryInput } from "../types";

export type PvpSeat = "player" | "opponent";

export interface PvpLobby {
  code: string;
  status: "waiting" | "active" | "finished" | string;
  host_user_id: string;
  guest_user_id: string | null;
  battle_id: string | null;
  created_at: string;
}

export interface PvpForfeitResponse {
  battle_id: string;
  status: "finished";
  /** Canonical seat that won (the seat opposite the player who forfeited). */
  winner: PvpSeat;
  /** Canonical seat that conceded. */
  forfeited_by: PvpSeat;
}

export interface RawPvpBattleState extends Omit<BattleStateResponse, "mode"> {
  mode: string;
  battle_type: "ai" | "pvp";
  pending_sides: PvpSeat[];
  owed_sides: PvpSeat[];
}

export interface PvpBattleState extends BattleStateResponse {
  battle_type: "ai" | "pvp";
  pending_sides: PvpSeat[];
  owed_sides: PvpSeat[];
  your_side: PvpSeat;
  your_turn: boolean;
  awaiting: PvpSeat[];
  opponent: { display_name: string | null };
}

export interface PvpEventBatch {
  events: BattleEvent[];
  latest_sequence: number;
}

export interface PvpPollTransport {
  getEvents(battleId: string, afterSequence?: number): Promise<PvpEventBatch>;
  getState(battleId: string): Promise<RawPvpBattleState>;
}

export interface PvpPollResult {
  deltas: BattleEvent[];
  tail: BattleEvent[];
  state: PvpBattleState;
  cursor: number | null;
}

export type PvpRoute =
  | { kind: "lobby" }
  | { kind: "join"; code: string }
  | { kind: "battle"; battleId: string };

export type PvpTeam = TeamEntryInput[];

export const PVP_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PVP_CODE_PATTERN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

/** Uppercase and drop separators from a typed or pasted invite code. */
export function normalizePvpCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]+/g, "");
}

/** Format a (possibly partial) code as XXX-XXX for display. */
export function formatPvpCode(input: string): string {
  const normalized = normalizePvpCode(input);
  if (normalized.length <= 3) return normalized;
  return `${normalized.slice(0, 3)}-${normalized.slice(3)}`;
}

export function isValidPvpCode(input: string): boolean {
  return PVP_CODE_PATTERN.test(normalizePvpCode(input));
}

/** Pull an invite code out of a full invite link or a bare code. */
export function extractPvpCode(input: string): string {
  const marker = "/pvp/join/";
  const index = input.indexOf(marker);
  if (index >= 0) {
    const tail = input.slice(index + marker.length).split(/[?#/]/)[0] ?? "";
    return normalizePvpCode(safeDecode(tail));
  }
  return normalizePvpCode(input);
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parsePvpHash(hash: string): PvpRoute | null {
  const clean = hash.startsWith("#") ? hash.slice(1) : hash;
  if (clean === "/pvp" || clean === "/pvp/") return { kind: "lobby" };
  const joinMatch = /^\/pvp\/join\/([^/?#]+)\/?$/.exec(clean);
  if (joinMatch?.[1]) {
    return { kind: "join", code: normalizePvpCode(safeDecode(joinMatch[1])) };
  }
  const battleMatch = /^\/pvp\/battle\/([^/?#]+)\/?$/.exec(clean);
  if (battleMatch?.[1]) {
    return { kind: "battle", battleId: safeDecode(battleMatch[1]) };
  }
  return null;
}

export function pvpBattleHash(battleId: string): string {
  return `#/pvp/battle/${encodeURIComponent(battleId)}`;
}

export function buildPvpInviteLink(
  code: string,
  location: Pick<Location, "origin" | "pathname"> = window.location
): string {
  return `${location.origin}${location.pathname}#/pvp/join/${encodeURIComponent(
    normalizePvpCode(code)
  )}`;
}

export function resolveYourSide(lobby: PvpLobby, userId: string): PvpSeat {
  return lobby.host_user_id === userId ? "player" : "opponent";
}

export function sortAndDedupeEvents(events: BattleEvent[]): BattleEvent[] {
  const bySequence = new Map<number, BattleEvent>();
  for (const event of events) bySequence.set(event.sequence, event);
  return [...bySequence.values()].sort((a, b) => a.sequence - b.sequence);
}

function flipSide(value: unknown): unknown {
  if (value === "player") return "opponent";
  if (value === "opponent") return "player";
  return value;
}

/** Re-express a canonical (host-perspective) event from one seat's view. */
export function adaptPvpEvent(raw: BattleEvent, yourSide: PvpSeat): BattleEvent {
  const out: BattleEvent = { ...raw };
  if (yourSide === "player") return out;

  if (out.actor === "player" || out.actor === "opponent") {
    out.actor = flipSide(out.actor) as PvpSeat;
  }
  if (out.target === "player" || out.target === "opponent") {
    out.target = flipSide(out.target) as PvpSeat;
  }
  const record = out as unknown as Record<string, unknown>;
  for (const name of Object.keys(record)) {
    if (name.endsWith("_player")) {
      const partner = `${name.slice(0, -"_player".length)}_opponent`;
      if (partner in record) {
        const mine = record[name];
        record[name] = record[partner];
        record[partner] = mine;
      }
    }
  }
  return out;
}

/**
 * Convert a canonical state payload into the requesting seat's view.
 * `available_actions` and `needs_switch` are already seat-specific and are
 * deliberately never touched here.
 */
export function adaptPvpState(raw: RawPvpBattleState, yourSide: PvpSeat): PvpBattleState {
  const base: PvpBattleState = {
    ...raw,
    mode: raw.mode === "fast" ? "fast" : "normal",
    player_team: [...raw.player_team],
    opponent_team: [...raw.opponent_team],
    available_actions: { ...raw.available_actions },
    your_side: yourSide,
    your_turn:
      raw.battle_type === "pvp" &&
      raw.status !== "created" &&
      raw.status !== "finished" &&
      raw.owed_sides.includes(yourSide),
    awaiting: raw.pending_sides.filter((seat) => seat !== yourSide),
    opponent: { display_name: null },
  };

  if (yourSide === "player") return base;

  base.player_team = [...raw.opponent_team];
  base.opponent_team = [...raw.player_team];
  base.player_active = raw.opponent_active ?? null;
  base.opponent_active = raw.player_active ?? null;
  base.player_idx = raw.opponent_idx ?? 0;
  base.opponent_idx = raw.player_idx ?? 0;
  if (raw.winner === "player" || raw.winner === "opponent") {
    base.winner = flipSide(raw.winner) as PvpSeat;
  }
  return base;
}

/**
 * One poll: fetch events first, then the authoritative state. A finished
 * battle drains any trailing events and fetches the final state again.
 */
export async function pollPvpOnce(
  battleId: string,
  yourSide: PvpSeat,
  cursor: number | null,
  transport: PvpPollTransport
): Promise<PvpPollResult> {
  const io = transport;
  const first = await io.getEvents(battleId, cursor ?? undefined);
  const deltas = sortAndDedupeEvents(
    first.events.map((event) => adaptPvpEvent(event, yourSide))
  );
  let nextCursor: number | null =
    first.latest_sequence >= 0 ? first.latest_sequence : cursor;

  let state = adaptPvpState(await io.getState(battleId), yourSide);
  let tail: BattleEvent[] = [];

  if (state.status === "finished") {
    const more = await io.getEvents(battleId, nextCursor ?? undefined);
    tail = sortAndDedupeEvents(
      more.events.map((event) => adaptPvpEvent(event, yourSide))
    );
    if (more.latest_sequence >= 0) nextCursor = more.latest_sequence;
    state = adaptPvpState(await io.getState(battleId), yourSide);
  }

  return { deltas, tail, state, cursor: nextCursor };
}
