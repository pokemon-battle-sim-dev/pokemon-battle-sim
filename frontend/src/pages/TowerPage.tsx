import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/client";
import { LeaveBattleDialog } from "../components/battle/LeaveBattleDialog";
import { useAccount } from "../store/account";
import { useTeamBuilder } from "../store/teamBuilder";
import { TowerAuthGate, TowerMessageCard } from "../tower/TowerParts";
import { TowerBattleStage } from "../tower/TowerBattleStage";
import { TowerOverview } from "../tower/TowerOverview";
import { TowerResultView } from "../tower/TowerResultView";
import { towerErrorCode, towerErrorKey } from "../tower/towerErrors";
import { buildTowerTeamOptions, towerBandForFloor, towerFloorResult } from "../tower/towerModel";
import {
  clearPendingTowerResult,
  loadPendingTowerResult,
  savePendingTowerResult,
  towerActiveView,
  towerNextFloorInfo,
  towerResultFromNext,
  towerResultFromRetire,
  type TowerResultState,
} from "../tower/towerState";
import type {
  TowerBattleInfo,
  TowerConfig,
  TowerRecord,
  TowerRun,
} from "../tower/types";
import "../styles/tower.css";

type TowerPhase = "loading" | "auth" | "setup" | "battle" | "result" | "error";
type RetireTarget = "battle" | "result";

export interface TowerPageProps {
  onExit: () => void;
  onGoTeam: () => void;
  onProgressChange?: (inProgress: boolean) => void;
}

/**
 * Battle Tower hub and run orchestrator. The server owns the run: this page
 * only drives the existing public AI battle endpoints and reports the
 * authoritative winner back through `/tower/runs/{id}/next`.
 */
export function TowerPage({ onExit, onGoTeam, onProgressChange }: TowerPageProps) {
  const { t } = useTranslation();
  const { account, openModal } = useAccount();
  const { team: builderTeam, teamName: builderTeamName } = useTeamBuilder();
  const accountKey = account?.username ?? null;

  const [phase, setPhase] = useState<TowerPhase>("loading");
  const [config, setConfig] = useState<TowerConfig | null>(null);
  const [record, setRecord] = useState<TowerRecord | null>(null);
  const [run, setRun] = useState<TowerRun | null>(null);
  const [battle, setBattle] = useState<TowerBattleInfo | null>(null);
  const [pendingActiveBattle, setPendingActiveBattle] = useState<TowerBattleInfo | null>(null);
  const [result, setResult] = useState<TowerResultState | null>(null);

  const [loadErrorKey, setLoadErrorKey] = useState<string | null>(null);
  const [authMessageKey, setAuthMessageKey] = useState<string | null>(null);
  const [setupErrorKey, setSetupErrorKey] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const [settling, setSettling] = useState(false);
  const [settleErrorKey, setSettleErrorKey] = useState<string | null>(null);
  const lastWinnerRef = useRef<string | null>(null);

  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [retireOpen, setRetireOpen] = useState(false);
  const [retiring, setRetiring] = useState(false);
  const [retireErrorKey, setRetireErrorKey] = useState<string | null>(null);
  const retireTargetRef = useRef<RetireTarget>("battle");
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // The tower is opened from cards further down the landing page; start each
  // phase at the top so the gate, setup, arena or result headline is visible.
  useEffect(() => {
    const scroller = document.querySelector<HTMLElement>(".app-shell__content");
    if (scroller) scroller.scrollTop = 0;
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [phase]);

  const refreshRecord = useCallback(async () => {
    try {
      const next = await api.getTowerRecord();
      if (mountedRef.current) setRecord(next);
    } catch {
      // The record is supplementary; a failed refresh must not break the run.
    }
  }, []);

  const bootstrap = useCallback(async () => {
    if (!accountKey) {
      setPhase("auth");
      setAuthMessageKey(null);
      setConfig(null);
      setRecord(null);
      setRun(null);
      setBattle(null);
      setResult(null);
      return;
    }
    setPhase("loading");
    setLoadErrorKey(null);
    setSetupErrorKey(null);
    setSettleErrorKey(null);
    try {
      const [nextConfig, nextRecord, active] = await Promise.all([
        api.getTowerConfig(),
        api.getTowerRecord(),
        api.getTowerActive(),
      ]);
      if (!mountedRef.current) return;
      setConfig(nextConfig);
      setRecord(nextRecord);
      const pendingResult = loadPendingTowerResult(accountKey, active);
      if (pendingResult) {
        setRun(pendingResult.run);
        setBattle(null);
        setPendingActiveBattle(null);
        setResult(pendingResult);
        setPhase("result");
        return;
      }
      const view = towerActiveView(active);
      setRun(view.run);
      setBattle(null);
      setPendingActiveBattle(view.phase === "battle" ? view.battle : null);
      setResult(null);
      setPhase("setup");
    } catch (error) {
      if (!mountedRef.current) return;
      if (towerErrorCode(error) === "AUTH_REQUIRED") {
        setAuthMessageKey(towerErrorKey(error));
        setPhase("auth");
      } else {
        setLoadErrorKey(towerErrorKey(error));
        setPhase("error");
      }
    }
  }, [accountKey]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    onProgressChange?.(phase === "battle");
    return () => onProgressChange?.(false);
  }, [phase, onProgressChange]);

  const teamOptions = useMemo(
    () =>
      buildTowerTeamOptions(builderTeam, builderTeamName, account?.savedTeams ?? [], {
        current: t("tower.overview.currentSquad"),
        savedFallback: t("tower.overview.teamNameFallback"),
      }),
    [builderTeam, builderTeamName, account?.savedTeams, t]
  );

  useEffect(() => {
    setSelectedTeamId((previous) => {
      if (previous && teamOptions.some((option) => option.id === previous)) return previous;
      return teamOptions[0]?.id ?? null;
    });
  }, [teamOptions]);

  const startClimb = async () => {
    if (starting) return;
    const selected = teamOptions.find((option) => option.id === selectedTeamId) ?? teamOptions[0];
    if (!selected) return;
    setStarting(true);
    setSetupErrorKey(null);
    if (accountKey) clearPendingTowerResult(accountKey);
    try {
      const started = await api.startTowerRun(selected.entries);
      if (!mountedRef.current) return;
      setRun(started.run);
      setBattle({
        battle_id: started.battle_id,
        floor: started.floor,
        opponent_preview: started.opponent_preview,
      });
      setResult(null);
      setSettleErrorKey(null);
      lastWinnerRef.current = null;
      setPhase("battle");
      void refreshRecord();
    } catch (error) {
      if (!mountedRef.current) return;
      if (towerErrorCode(error) === "AUTH_REQUIRED") {
        setAuthMessageKey(towerErrorKey(error));
        setPhase("auth");
      } else {
        setSetupErrorKey(towerErrorKey(error));
      }
    } finally {
      if (mountedRef.current) setStarting(false);
    }
  };

  const advance = useCallback(
    async (targetRun: TowerRun, targetBattle: TowerBattleInfo, winner: string | null) => {
      if (settling) return;
      const floorResult = towerFloorResult(winner);
      if (!floorResult) {
        setSettleErrorKey("tower.errors.unexpectedResult");
        return;
      }
      setSettling(true);
      setSettleErrorKey(null);
      try {
        const next = await api.advanceTowerRun(targetRun.run_id, floorResult, targetBattle.floor);
        if (!mountedRef.current) return;
        let active = null;
        if (!next.finished && next.next) {
          try {
            active = await api.getTowerActive();
          } catch {
            // Preview is optional; the result screen still allows continuing.
          }
        }
        const nextInfo = towerNextFloorInfo(next, active);
        const nextResult = towerResultFromNext(
          next,
          floorResult,
          active && nextInfo.nextBattleId ? active : null
        );
        setRun(next.run);
        setResult(nextResult);
        if (accountKey && floorResult === "won" && !nextResult.finished) {
          savePendingTowerResult(accountKey, nextResult);
        } else if (accountKey) {
          clearPendingTowerResult(accountKey);
        }
        setSettleErrorKey(null);
        // Keep TowerBattleStage mounted on the Battle Summary screen; the user
        // advances to TowerResultView (floor settlement) via onAcknowledgeSummary.
        void refreshRecord();
      } catch (error) {
        if (!mountedRef.current) return;
        if (towerErrorCode(error) === "AUTH_REQUIRED") {
          setAuthMessageKey(towerErrorKey(error));
          setPhase("auth");
        } else {
          setSettleErrorKey(towerErrorKey(error));
        }
      } finally {
        if (mountedRef.current) setSettling(false);
      }
    },
    [settling, refreshRecord, accountKey]
  );

  const handleFinished = useCallback(
    (winner: string | null) => {
      lastWinnerRef.current = winner;
      if (!run || !battle) return;
      void advance(run, battle, winner);
    },
    [run, battle, advance]
  );

  const retrySettle = () => {
    if (!run || !battle) return;
    void advance(run, battle, lastWinnerRef.current);
  };

  const resumeActive = useCallback(async () => {
    setPhase("loading");
    setLoadErrorKey(null);
    try {
      const active = await api.getTowerActive();
      if (!mountedRef.current) return;
      const view = towerActiveView(active);
      setRun(view.run);
      setBattle(view.battle);
      setResult(null);
      setPhase(view.phase);
    } catch (error) {
      if (!mountedRef.current) return;
      if (towerErrorCode(error) === "AUTH_REQUIRED") {
        setAuthMessageKey(towerErrorKey(error));
        setPhase("auth");
      } else {
        setLoadErrorKey(towerErrorKey(error));
        setPhase("error");
      }
    }
  }, []);

  const acknowledgeSummary = useCallback(() => {
    if (!result) return;
    setBattle(null);
    setPhase("result");
  }, [result]);

  const continueNextFloor = () => {
    if (!result || result.finished) return;
    if (accountKey) clearPendingTowerResult(accountKey);
    const nextFloor = result.nextFloor;
    if (!nextFloor) return;
    if (result.nextBattleId) {
      setBattle({
        battle_id: result.nextBattleId,
        floor: nextFloor,
        opponent_preview: result.nextPreview,
      });
      setSettleErrorKey(null);
      lastWinnerRef.current = null;
      setPhase("battle");
    } else {
      void resumeActive();
    }
  };

  const climbAgain = () => {
    if (accountKey) clearPendingTowerResult(accountKey);
    setResult(null);
    setRun(null);
    setBattle(null);
    setSettleErrorKey(null);
    setSetupErrorKey(null);
    lastWinnerRef.current = null;
    setPhase("setup");
    void refreshRecord();
  };

  const requestRetire = (target: RetireTarget) => {
    if (!run || retiring) return;
    retireTargetRef.current = target;
    setRetireErrorKey(null);
    setRetireOpen(true);
  };

  const cancelRetire = () => {
    if (retiring) return;
    setRetireOpen(false);
    setRetireErrorKey(null);
  };

  const confirmRetire = async () => {
    if (!run || retiring) return;
    setRetiring(true);
    setRetireErrorKey(null);
    try {
      const retired = await api.retireTowerRun(run.run_id);
      if (!mountedRef.current) return;
      if (accountKey) clearPendingTowerResult(accountKey);
      setRetireOpen(false);
      setRun(retired.run);
      setBattle(null);
      setSettleErrorKey(null);
      const previous = retireTargetRef.current === "result" ? result : null;
      setResult(towerResultFromRetire(retired, previous));
      setPhase("result");
      void refreshRecord();
    } catch (error) {
      if (!mountedRef.current) return;
      if (towerErrorCode(error) === "AUTH_REQUIRED") {
        setRetireOpen(false);
        setAuthMessageKey(towerErrorKey(error));
        setPhase("auth");
      } else {
        setRetireErrorKey(towerErrorKey(error));
      }
    } finally {
      if (mountedRef.current) setRetiring(false);
    }
  };

  let content: ReactNode;
  if (phase === "auth") {
    content = (
      <TowerAuthGate
        onSignIn={openModal}
        onRetry={account ? () => void bootstrap() : undefined}
        onExit={onExit}
        signedIn={Boolean(account)}
        messageKey={authMessageKey}
      />
    );
  } else if (phase === "error") {
    content = (
      <TowerMessageCard
        titleKey="tower.error.title"
        bodyKey="tower.error.body"
        errorKey={loadErrorKey}
        onRetry={() => void bootstrap()}
        onExit={onExit}
      />
    );
  } else if (phase === "setup" && config) {
    content = (
      <TowerOverview
        config={config}
        record={record}
        teamOptions={teamOptions}
        selectedTeamId={selectedTeamId}
        onSelectTeam={setSelectedTeamId}
        activeRunBanner={
          pendingActiveBattle
            ? {
                floor: pendingActiveBattle.floor,
                maxFloors: config.maxFloors,
                onResume: () => {
                  setBattle(pendingActiveBattle);
                  setPendingActiveBattle(null);
                  setPhase("battle");
                },
              }
            : undefined
        }
        onStart={() => void startClimb()}
        starting={starting}
        setupErrorKey={setupErrorKey}
        onGoTeam={onGoTeam}
        onExit={onExit}
      />
    );
  } else if (phase === "result" && result) {
    content = (
      <TowerResultView
        result={result}
        record={record}
        config={config}
        onContinue={continueNextFloor}
        onRetire={() => requestRetire("result")}
        onClimbAgain={climbAgain}
        onBackHome={onExit}
      />
    );
  } else if (phase === "battle" && run && battle && config) {
    content = (
      <TowerBattleStage
        battle={battle}
        config={config}
        band={towerBandForFloor(config, battle.floor)}
        settling={settling}
        settleErrorKey={settleErrorKey}
        resultReady={Boolean(result)}
        onFinished={handleFinished}
        onAcknowledgeSummary={acknowledgeSummary}
        onExit={onExit}
        onRequestRetire={() => requestRetire("battle")}
        onRetrySettle={retrySettle}
      />
    );
  } else {
    content = (
      <TowerMessageCard
        loading
        titleKey="tower.loading.title"
        bodyKey="tower.loading.body"
        onExit={onExit}
      />
    );
  }

  return (
    <>
      {content}
      <LeaveBattleDialog
        open={retireOpen}
        onStay={cancelRetire}
        onLeave={() => void confirmRetire()}
        title={t("tower.battle.retireTitle")}
        body={t("tower.battle.retireBody")}
        stayLabel={t("tower.battle.retireStay")}
        leaveLabel={retiring ? t("tower.battle.retiring") : t("tower.battle.retireLeave")}
        pending={retiring}
        pendingLabel={t("tower.battle.retiring")}
        error={retireErrorKey ? t(retireErrorKey) : null}
      />
    </>
  );
}
