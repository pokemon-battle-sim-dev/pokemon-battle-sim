// Local data store (Phase 4) — IndexedDB-backed persistence for browser-local
// gameplay, with a versioned schema and a graceful in-memory fallback.
//
// Service Worker caching is intentionally NOT introduced here (constraint #10):
// it must wait until a reliable resource/data inventory exists. This module only
// persists structured game data (teams, settings, battle results) so offline
// single-player can save and restore without a backend.
//
// Schema versioning: every write records a schemaVersion; on load, a mismatch
// returns the fallback rather than guessing at a migration.

import type { PersistentGameData, BattleSnapshot } from "../battle/runtime/contracts";
import type { PokedexCatalog, TeamEntryInput } from "../types";

const DB_NAME = "pokemon-battle-local";
const DB_VERSION = 1;
const SCHEMA_VERSION = 1;
/** Key under which the single canonical JSON document is stored. */
const DOC_STORE = "documents";
const DOC_KEY = "persistent-game-data";

export interface BattleResultRecord {
  /** Timestamp (ms) of the battle end. */
  endedAt: number;
  winner: string | null;
  turnCount: number;
  /** Final snapshot (for replay/restore). */
  snapshot: BattleSnapshot;
}

interface GameDoc {
  schemaVersion: number;
  teams: TeamEntryInput[][];
  settings: PersistentGameData["settings"];
  results: BattleResultRecord[];
  catalog?: PokedexCatalog | null;
}

function emptyDoc(): GameDoc {
  return { schemaVersion: SCHEMA_VERSION, teams: [], settings: { theme: "classic", language: "en" }, results: [] };
}

/** An in-memory fallback used when IndexedDB is unavailable (and in tests). */
function createMemoryFallback() {
  let doc: GameDoc = emptyDoc();
  return {
    async read(): Promise<GameDoc | null> {
      return doc;
    },
    async write(next: GameDoc): Promise<void> {
      doc = next;
    },
  };
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("indexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DOC_STORE)) {
        db.createObjectStore(DOC_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("indexedDB open failed"));
  });
}

async function idbRead(db: IDBDatabase): Promise<GameDoc | null> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DOC_STORE, "readonly");
    const req = tx.objectStore(DOC_STORE).get(DOC_KEY);
    req.onsuccess = () => resolve((req.result as GameDoc) ?? null);
    req.onerror = () => reject(req.error ?? new Error("read failed"));
  });
}

async function idbWrite(db: IDBDatabase, doc: GameDoc): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DOC_STORE, "readwrite");
    tx.objectStore(DOC_STORE).put(doc, DOC_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("write failed"));
  });
}

export interface LocalStore {
  load(): Promise<PersistentGameData>;
  save(data: PersistentGameData): Promise<void>;
  saveResult(result: BattleResultRecord): Promise<void>;
  loadResults(): Promise<BattleResultRecord[]>;
  saveCatalog(catalog: PokedexCatalog): Promise<void>;
  loadCatalog(): Promise<PokedexCatalog | null>;
  clear(): Promise<void>;
}

export function createLocalStore(): LocalStore {
  let dbPromise: Promise<IDBDatabase | null> | null = null;
  const memory = createMemoryFallback();

  const backend = {
    async read(): Promise<GameDoc | null> {
      if (!dbPromise) {
        dbPromise = openDb().catch(() => null);
      }
      const db = await dbPromise;
      if (!db) return memory.read();
      try {
        return await idbRead(db);
      } catch {
        return memory.read();
      }
    },
    async write(doc: GameDoc): Promise<void> {
      if (!dbPromise) {
        dbPromise = openDb().catch(() => null);
      }
      const db = await dbPromise;
      if (!db) {
        await memory.write(doc);
        return;
      }
      try {
        await idbWrite(db, doc);
      } catch {
        await memory.write(doc);
      }
    },
  };

  const readDoc = async (): Promise<GameDoc> => {
    const raw = await backend.read();
    if (!raw || raw.schemaVersion !== SCHEMA_VERSION) return emptyDoc();
    return raw;
  };

  return {
    async load(): Promise<PersistentGameData> {
      const doc = await readDoc();
      return { teams: doc.teams, settings: doc.settings };
    },
    async save(data: PersistentGameData): Promise<void> {
      const doc = await readDoc();
      doc.teams = data.teams;
      doc.settings = data.settings;
      await backend.write(doc);
    },
    async saveResult(result: BattleResultRecord): Promise<void> {
      const doc = await readDoc();
      doc.results.push(result);
      // Keep only the most recent N results to bound storage growth.
      doc.results = doc.results.slice(-50);
      await backend.write(doc);
    },
    async loadResults(): Promise<BattleResultRecord[]> {
      const doc = await readDoc();
      return doc.results;
    },
    async saveCatalog(catalog: PokedexCatalog): Promise<void> {
      const doc = await readDoc();
      doc.catalog = catalog;
      await backend.write(doc);
    },
    async loadCatalog(): Promise<PokedexCatalog | null> {
      const doc = await readDoc();
      return doc.catalog ?? null;
    },
    async clear(): Promise<void> {
      await backend.write(emptyDoc());
    },
  };
}
