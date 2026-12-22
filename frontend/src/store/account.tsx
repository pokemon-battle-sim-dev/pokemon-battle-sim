import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  createAccountStore,
  type AccountCustomization,
  type BattleHistoryRecord,
  type PublicAccountProfile,
} from "../data/accountStore";
import { computeTrainerStats, type TrainerStats } from "../utils/trainerProfile";
import type { BuiltPokemon, TeamEntryInput } from "../types";

interface AccountContextValue {
  account: PublicAccountProfile | null;
  trainerStats: TrainerStats;
  modalOpen: boolean;
  openModal: () => void;
  closeModal: () => void;
  register: (username: string, password: string, displayName?: string) => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  updateProfile: (patch: AccountCustomization) => Promise<void>;
  savePokemon: (label: string, pokemon: BuiltPokemon, side?: "player" | "opponent" | "any") => Promise<void>;
  deletePokemon: (id: string) => Promise<void>;
  saveTeam: (name: string, entries: TeamEntryInput[], side: "player" | "opponent") => Promise<void>;
  updateTeam: (
    id: string,
    patch: { name?: string; entries?: TeamEntryInput[]; side?: "player" | "opponent" }
  ) => Promise<void>;
  duplicateTeam: (id: string) => Promise<void>;
  renameTeam: (id: string, name: string) => Promise<void>;
  deleteTeam: (id: string) => Promise<void>;
  recordBattle: (entry: Omit<BattleHistoryRecord, "id">) => Promise<void>;
  deleteBattleHistory: (id: string) => Promise<void>;
}

const AccountContext = createContext<AccountContextValue | null>(null);

export function AccountProvider({ children }: { children: ReactNode }) {
  const store = useMemo(() => createAccountStore(), []);
  const [account, setAccount] = useState<PublicAccountProfile | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    void store.getActiveProfile().then((prof) => {
      if (prof) setAccount(prof);
    });
  }, [store]);

  const register = useCallback(
    async (username: string, password: string, displayName?: string) => {
      setAccount(await store.register(username, password, displayName));
    },
    [store]
  );

  const login = useCallback(
    async (username: string, password: string) => {
      setAccount(await store.login(username, password));
    },
    [store]
  );

  const logout = useCallback(() => {
    store.logout();
    setAccount(null);
  }, [store]);

  const savePokemon = useCallback(
    async (label: string, pokemon: BuiltPokemon, side: "player" | "opponent" | "any" = "any") => {
      setAccount(await store.savePokemon(label, pokemon, side));
    },
    [store]
  );

  const deletePokemon = useCallback(
    async (id: string) => {
      setAccount(await store.deletePokemon(id));
    },
    [store]
  );

  const saveTeam = useCallback(
    async (name: string, entries: TeamEntryInput[], side: "player" | "opponent") => {
      setAccount(await store.saveTeam(name, entries, side));
    },
    [store]
  );

  const updateTeam = useCallback(
    async (
      id: string,
      patch: { name?: string; entries?: TeamEntryInput[]; side?: "player" | "opponent" }
    ) => {
      setAccount(await store.updateTeam(id, patch));
    },
    [store]
  );

  const deleteTeam = useCallback(
    async (id: string) => {
      setAccount(await store.deleteTeam(id));
    },
    [store]
  );

  const recordBattle = useCallback(
    async (entry: Omit<BattleHistoryRecord, "id">) => {
      const updated = await store.recordBattle(entry);
      if (updated) setAccount(updated);
    },
    [store]
  );

  const deleteBattleHistory = useCallback(
    async (id: string) => {
      setAccount(await store.deleteBattleHistory(id));
    },
    [store]
  );

  const updateProfile = useCallback(
    async (patch: AccountCustomization) => {
      setAccount(await store.updateProfile(patch));
    },
    [store]
  );

  const duplicateTeam = useCallback(
    async (id: string) => {
      setAccount(await store.duplicateTeam(id));
    },
    [store]
  );

  const renameTeam = useCallback(
    async (id: string, name: string) => {
      setAccount(await store.renameTeam(id, name));
    },
    [store]
  );

  const trainerStats = useMemo(() => computeTrainerStats(account), [account]);

  const value = useMemo<AccountContextValue>(
    () => ({
      account,
      trainerStats,
      modalOpen,
      openModal: () => setModalOpen(true),
      closeModal: () => setModalOpen(false),
      register,
      login,
      logout,
      updateProfile,
      savePokemon,
      deletePokemon,
      saveTeam,
      updateTeam,
      duplicateTeam,
      renameTeam,
      deleteTeam,
      recordBattle,
      deleteBattleHistory,
    }),
    [account, trainerStats, modalOpen, register, login, logout, updateProfile, savePokemon, deletePokemon, saveTeam, updateTeam, duplicateTeam, renameTeam, deleteTeam, recordBattle, deleteBattleHistory]
  );

  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export function useAccount(): AccountContextValue {
  const ctx = useContext(AccountContext);
  if (!ctx) throw new Error("useAccount must be used within AccountProvider");
  return ctx;
}
