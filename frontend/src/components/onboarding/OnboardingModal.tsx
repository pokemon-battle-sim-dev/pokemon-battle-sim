import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Mascot } from "../Mascot";
import { getPokemonSprite } from "../../utils/pokemonAssets";
import { typeName } from "../../utils/format";
import { typeColor } from "../../utils/typeColors";
import { ArrowRightIcon, CheckIcon } from "../Icons";

export type TrainerInterest = "competitive" | "collector" | "casual";

const STARTERS = ["bulbasaur", "charmander", "squirtle"] as const;

const INTERESTS: { id: TrainerInterest; icon: string }[] = [
  { id: "competitive", icon: "⚔" },
  { id: "collector", icon: "✦" },
  { id: "casual", icon: "☾" },
];

const STORAGE_KEY = "pokemon-battle:onboarding";

export interface OnboardingResult {
  interest: TrainerInterest;
  starter: string;
}

function loadResult(): OnboardingResult | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.seen ? (parsed as OnboardingResult) : null;
  } catch {
    return null;
  }
}

export function saveOnboarding(result: OnboardingResult): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...result, seen: true }));
  } catch {
    /* storage unavailable — onboarding simply repeats next visit */
  }
}

/**
 * First-run onboarding (a compact "Primeira Jornada"): the Ditto mascot walks
 * the trainer through welcome → interest → starter, then hands off to the app.
 * Shown once per device; the result is a device record, never account data.
 */
export function OnboardingModal({
  onDone,
}: {
  onDone: (result: OnboardingResult) => void;
}) {
  const { t } = useTranslation();
  const [step, setStep] = useState(0);
  const [interest, setInterest] = useState<TrainerInterest | null>(null);
  const [starter, setStarter] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);

  // Fade-in on mount.
  useEffect(() => {
    const id = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const finish = () => {
    if (!interest || !starter) return;
    onDone({ interest, starter });
  };

  return (
    <div className={`ob-scrim${visible ? " ob-in" : ""}`}>
      <div className="ob-panel" role="dialog" aria-modal="true" aria-label={t("onboarding.title")}>
        {/* Progress dots */}
        <div className="ob-progress" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={`ob-dot${i <= step ? " ob-dot-on" : ""}${i === step ? " ob-dot-now" : ""}`} />
          ))}
        </div>

        {step === 0 && (
          <div className="ob-step">
            <Mascot size={92} mood="celebrate" />
            <h2>{t("onboarding.welcomeTitle")}</h2>
            <p>{t("onboarding.welcomeBody")}</p>
            <button type="button" className="nav-btn nav-btn-primary ob-cta" onClick={() => setStep(1)}>
              <span>{t("onboarding.welcomeCta")}</span>
              <ArrowRightIcon size={15} />
            </button>
          </div>
        )}

        {step === 1 && (
          <div className="ob-step">
            <h2>{t("onboarding.interestTitle")}</h2>
            <p className="ob-sub">{t("onboarding.interestBody")}</p>
            <div className="ob-grid ob-grid-3">
              {INTERESTS.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  className={`ob-card${interest === it.id ? " ob-card-on" : ""}`}
                  onClick={() => setInterest(it.id)}
                >
                  <span className="ob-card-icon" aria-hidden="true">{it.icon}</span>
                  <b>{t(`onboarding.interest.${it.id}`)}</b>
                  <small>{t(`onboarding.interest.${it.id}Desc`)}</small>
                </button>
              ))}
            </div>
            <button
              type="button"
              className="nav-btn nav-btn-primary ob-cta"
              disabled={!interest}
              onClick={() => setStep(2)}
            >
              <span>{t("onboarding.next")}</span>
              <ArrowRightIcon size={15} />
            </button>
          </div>
        )}

        {step === 2 && (
          <div className="ob-step">
            <h2>{t("onboarding.starterTitle")}</h2>
            <p className="ob-sub">{t("onboarding.starterBody")}</p>
            <div className="ob-grid ob-grid-3">
              {STARTERS.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`ob-card ob-starter${starter === s ? " ob-card-on" : ""}`}
                  onClick={() => setStarter(s)}
                  style={{ "--ob-type": typeColor(s === "bulbasaur" ? "grass" : s === "charmander" ? "fire" : "water") } as React.CSSProperties}
                >
                  <img src={getPokemonSprite(s, "front")} alt={typeName(s)} />
                  <b>{t(`onboarding.starter.${s}`)}</b>
                </button>
              ))}
            </div>
            <button
              type="button"
              className="nav-btn nav-btn-primary ob-cta"
              disabled={!starter}
              onClick={() => setStep(3)}
            >
              <span>{t("onboarding.next")}</span>
              <ArrowRightIcon size={15} />
            </button>
          </div>
        )}

        {step === 3 && (
          <div className="ob-step">
            <Mascot size={84} mood="happy" />
            <h2>{t("onboarding.doneTitle")}</h2>
            <p className="ob-sub">{t("onboarding.doneBody")}</p>
            <div className="ob-summary">
              <span>
                <CheckIcon size={13} />
                {t(`onboarding.interest.${interest}`)}
              </span>
              <span>
                <CheckIcon size={13} />
                {t(`onboarding.starter.${starter}`)}
              </span>
            </div>
            <button type="button" className="nav-btn nav-btn-primary ob-cta" onClick={finish}>
              <span>{t("onboarding.doneCta")}</span>
              <ArrowRightIcon size={15} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Whether the onboarding modal should appear on this device. */
export function shouldShowOnboarding(): boolean {
  return loadResult() === null;
}
