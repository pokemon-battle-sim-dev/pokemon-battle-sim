// In-memory fake of the accounts HTTP API for Vitest. Mirrors the behaviour of
// `src/server/routes/accounts.py` closely enough to exercise `accountStore.ts`
// without a real backend: per-account data, case-insensitive usernames, the
// `{"detail":{"code","message"}}` error envelope, and the same collection caps.

import { vi } from "vitest";
import type { AccountProfile } from "./accountStore";

type Profile = AccountProfile;

export interface MockAccountApi {
  reset(): void;
}

export function installMockAccountApi(): MockAccountApi {
  const users = new Map<string, { password: string; profile: Profile }>();
  const tokens = new Map<string, string>();
  let seq = 0;
  const id = (p: string) => `${p}-${++seq}`;
  const clone = <T>(v: T): T => structuredClone(v);

  const getProfile = (username: string): Profile => clone(users.get(username)!.profile);
  const resolveUser = (token: string | null): string | null =>
    token ? tokens.get(token) ?? null : null;
  const ok = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body });
  const error = (status: number, code: string, message: string) =>
    ok(status, { detail: { code, message } });

  const handle = (path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    const headers = (init.headers ?? {}) as Record<string, string>;
    const token = headers.Authorization?.startsWith("Bearer ")
      ? headers.Authorization.slice(7)
      : null;

    if (method === "POST" && path === "/auth/register") {
      const username = String(body.username).trim().toLowerCase();
      if (users.has(username)) return error(409, "USERNAME_EXISTS", "Username already exists.");
      const profile: Profile = {
        username,
        displayName: String(body.displayName || "").trim() || String(body.username).trim(),
        bio: "",
        createdAt: Date.now(),
        savedPokemon: [],
        savedTeams: [],
        battleHistory: [],
      };
      users.set(username, { password: body.password, profile });
      const tok = id("tok");
      tokens.set(tok, username);
      return ok(201, { token: tok, profile: clone(profile) });
    }

    if (method === "POST" && path === "/auth/login") {
      const username = String(body.username).trim().toLowerCase();
      const user = users.get(username);
      if (!user) return error(404, "ACCOUNT_NOT_FOUND", "Account not found.");
      if (user.password !== body.password) return error(401, "INCORRECT_PASSWORD", "Incorrect password.");
      const tok = id("tok");
      tokens.set(tok, username);
      return ok(200, { token: tok, profile: getProfile(username) });
    }

    const username = resolveUser(token);
    if (!username) return error(401, "AUTH_REQUIRED", "Authentication required.");
    const user = users.get(username)!;

    if (method === "GET" && path === "/account") return ok(200, getProfile(username));

    if (method === "PATCH" && path === "/account") {
      if (body.displayName?.trim()) user.profile.displayName = body.displayName.trim().slice(0, 32);
      if (body.bio !== undefined) user.profile.bio = body.bio;
      for (const field of ["avatarSpecies", "bannerColor", "favoriteType", "equippedTitle"] as const) {
        if (body[field] !== undefined && body[field] !== null) user.profile[field] = body[field];
      }
      return ok(200, getProfile(username));
    }

    if (method === "POST" && path === "/account/pokemon") {
      user.profile.savedPokemon = [
        { id: id("mon"), label: body.label || body.pokemon.name, side: body.side, pokemon: clone(body.pokemon), savedAt: Date.now() },
        ...user.profile.savedPokemon,
      ].slice(0, 100);
      return ok(201, getProfile(username));
    }

    const pokeDel = path.match(/^\/account\/pokemon\/(.+)$/);
    if (method === "DELETE" && pokeDel) {
      user.profile.savedPokemon = user.profile.savedPokemon.filter((m) => m.id !== pokeDel[1]);
      return ok(200, getProfile(username));
    }

    if (method === "POST" && path === "/account/teams") {
      user.profile.savedTeams = [
        { id: id("team"), name: body.name, side: body.side, entries: clone(body.entries), savedAt: Date.now() },
        ...user.profile.savedTeams,
      ].slice(0, 50);
      return ok(201, getProfile(username));
    }

    const dup = path.match(/^\/account\/teams\/(.+)\/duplicate$/);
    if (method === "POST" && dup) {
      const found = user.profile.savedTeams.find((t) => t.id === dup[1]);
      if (found) {
        user.profile.savedTeams = [
          { id: id("team"), name: `${found.name} (Copy)`, side: found.side, entries: clone(found.entries), savedAt: Date.now() },
          ...user.profile.savedTeams,
        ].slice(0, 50);
      }
      return ok(201, getProfile(username));
    }

    const teamPatch = path.match(/^\/account\/teams\/(.+)$/);
    if (method === "PATCH" && teamPatch) {
      const tid = teamPatch[1];
      user.profile.savedTeams = user.profile.savedTeams.map((t) => {
        if (t.id !== tid) return t;
        return {
          ...t,
          name: body.name?.trim() ? body.name.trim().slice(0, 48) : t.name,
          side: body.side ?? t.side,
          entries: body.entries ? clone(body.entries) : t.entries,
          savedAt: Date.now(),
        };
      });
      return ok(200, getProfile(username));
    }

    const teamDel = path.match(/^\/account\/teams\/(.+)$/);
    if (method === "DELETE" && teamDel) {
      user.profile.savedTeams = user.profile.savedTeams.filter((t) => t.id !== teamDel[1]);
      return ok(200, getProfile(username));
    }

    if (method === "POST" && path === "/account/battles") {
      user.profile.battleHistory = [
        { id: id("hist"), category: body.category ?? body.mode, ...body },
        ...user.profile.battleHistory,
      ].slice(0, 50);
      return ok(201, getProfile(username));
    }

    const battleDel = path.match(/^\/account\/battles\/(.+)$/);
    if (method === "DELETE" && battleDel) {
      const target = user.profile.battleHistory.find((h) => h.id === battleDel[1]);
      if (target) {
        const cat = String(target.category ?? target.mode ?? "").toLowerCase();
        if (cat === "pvp" || cat === "tower" || target.mode !== "local") {
          return error(
            403,
            "BATTLE_DELETE_FORBIDDEN",
            "Only local battle records can be deleted; PvP and Battle Tower records are permanent."
          );
        }
        user.profile.battleHistory = user.profile.battleHistory.filter((h) => h.id !== battleDel[1]);
      }
      return ok(200, getProfile(username));
    }

    return error(404, "NOT_FOUND", "Not found.");
  };

  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    return handle(url.replace("/api/v1", ""), init);
  });
  vi.stubGlobal("fetch", fetchMock);

  return {
    reset: () => {
      users.clear();
      tokens.clear();
    },
  };
}
