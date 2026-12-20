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
  type BattleHistoryRecord,
  type PublicAccountProfile,
} from "../data/accountStore";
import type { BuiltPokemon, TeamEntryInput } from "../types";

interface AccountContextValue {
  account: PublicAccountProfile | null;
  modalOpen: boolean;
  openModal: () => void;
  closeModal: () => void;
  register: (username: string, password: string, displayName?: string) => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  savePokemon: (label: string, pokemon: BuiltPokemon, side?: "player" | "opponent" | "any") => Promise<void>;
  deletePokemon: (id: string) => Promise<void>;
  saveTeam: (name: string, entries: TeamEntryInput[], side: "player" | "opponent") => Promise<void>;
  deleteTeam: (id: string) => Promise<void>;
  recordBattle: (entry: Omit<BattleHistoryRecord, "id">) => Promise<void>;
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

  const value = useMemo<AccountContextValue>(
    () => ({
      account,
      modalOpen,
      openModal: () => setModalOpen(true),
      closeModal: () => setModalOpen(false),
      register,
      login,
      logout,
      savePokemon,
      deletePokemon,
      saveTeam,
      deleteTeam,
      recordBattle,
    }),
    [account, modalOpen, register, login, logout, savePokemon, deletePokemon, saveTeam, deleteTeam, recordBattle]
  );

  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export function useAccount(): AccountContextValue {
  const ctx = useContext(AccountContext);
  if (!ctx) throw new Error("useAccount must be used within AccountProvider");
  return ctx;
}
