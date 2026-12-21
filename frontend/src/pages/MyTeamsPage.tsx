import { useTranslation } from "react-i18next";
import {
  ArrowRightIcon,
  CheckIcon,
  LayersIcon,
  PencilIcon,
  PokeballIcon,
} from "../components/Icons";
import { useAccount } from "../store/account";
import { MAX_TEAM_SIZE, useTeamBuilder } from "../store/teamBuilder";
import type { SavedTeamRecord } from "../data/accountStore";
import { newId, titleCase } from "../utils/format";
import { getPokemonImage } from "../utils/pokemonAssets";
import "../styles/my-teams.css";

export type TeamBuilderActions = Pick<
  ReturnType<typeof useTeamBuilder>,
  "replaceTeam" | "setLinkedTeam"
>;

/**
 * Copy a saved team into the builder store and link it to its saved record so
 * the next save updates the same team instead of creating a duplicate.
 */
export function prepareTeamForBuilder(
  record: SavedTeamRecord,
  replaceTeam: TeamBuilderActions["replaceTeam"],
  setLinkedTeam: TeamBuilderActions["setLinkedTeam"],
) {
  const side = record.side === "opponent" ? "opponent" : "player";
  const entries = record.entries
    .slice(0, MAX_TEAM_SIZE)
    .map((entry) => ({ id: newId(), pokemon: structuredClone(entry.pokemon) }));
  replaceTeam(entries, side);
  setLinkedTeam(record.id, record.name, side);
}

export function MyTeamsPage({ onOpenBuilder }: { onOpenBuilder: () => void }) {
  const { t, i18n } = useTranslation();
  const { account, openModal } = useAccount();
  const { replaceTeam, setLinkedTeam } = useTeamBuilder();
  const isZh = i18n.language.startsWith("zh");
  const dateFormatter = new Intl.DateTimeFormat(isZh ? "zh-CN" : "en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  const teams = account?.savedTeams ?? [];

  const editTeam = (record: SavedTeamRecord) => {
    prepareTeamForBuilder(record, replaceTeam, setLinkedTeam);
    onOpenBuilder();
  };

  return (
    <div className="app my-teams-page">
      <header className="mt-head">
        <div>
          <div className="mt-kicker">{t("myTeams.kicker")}</div>
          <h1 className="mt-title">{t("myTeams.title")}</h1>
          <p className="mt-lead">{t("myTeams.lead")}</p>
        </div>
        {account && (
          <div className="mt-count">
            <LayersIcon size={15} />
            <span>{t("myTeams.countLabel", { count: teams.length })}</span>
          </div>
        )}
      </header>

      {!account ? (
        <section className="mt-signed-out" data-testid="my-teams-signed-out">
          <div className="mt-signed-out__intro">
            <span className="mt-empty-icon" aria-hidden="true">
              <PokeballIcon size={28} />
            </span>
            <h2>{t("myTeams.signedOutTitle")}</h2>
            <p>{t("myTeams.signedOutBody")}</p>
            <div className="mt-actions">
              <button type="button" className="mt-btn mt-btn--primary" onClick={openModal}>
                <span>{t("myTeams.signIn")}</span>
                <ArrowRightIcon size={15} />
              </button>
              <a className="mt-btn" href="#/team">
                <span>{t("myTeams.openBuilder")}</span>
              </a>
            </div>
          </div>
          <div className="mt-steps">
            <h2>{t("myTeams.signedOutStepsTitle")}</h2>
            <ol>
              {[1, 2, 3].map((step) => (
                <li key={step}>
                  <span className="mt-step-num" aria-hidden="true">
                    {step === 1 ? <PencilIcon size={15} /> : step === 2 ? <LayersIcon size={15} /> : <CheckIcon size={15} />}
                  </span>
                  <div>
                    <h3>{t(`myTeams.signedOutStep${step}Title`)}</h3>
                    <p>{t(`myTeams.signedOutStep${step}Body`)}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>
      ) : teams.length === 0 ? (
        <section className="mt-empty" data-testid="my-teams-empty">
          <span className="mt-empty-icon" aria-hidden="true">
            <LayersIcon size={28} />
          </span>
          <h2>{t("myTeams.emptyTitle")}</h2>
          <p>{t("myTeams.emptyBody")}</p>
          <a className="mt-btn mt-btn--primary" href="#/team">
            <span>{t("myTeams.openBuilderCta")}</span>
            <ArrowRightIcon size={15} />
          </a>
        </section>
      ) : (
        <section aria-label={t("myTeams.listLabel")}>
          <ul className="mt-grid">
            {teams.map((record) => {
              const lead = record.entries[0]?.pokemon;
              const side = record.side === "opponent" ? "opponent" : "player";
              const updated = record.savedAt
                ? dateFormatter.format(new Date(record.savedAt))
                : "—";
              const editLabel = t("myTeams.editAria", { name: record.name });
              return (
                <li key={record.id} data-team-id={record.id}>
                  <article className="mt-card">
                    <div className={`mt-card__sprite${lead ? "" : " mt-card__sprite--empty"}`}>
                      {lead ? (
                        <img
                          src={getPokemonImage(lead.name, "thumb")}
                          alt={titleCase(lead.name)}
                          loading="lazy"
                        />
                      ) : (
                        <LayersIcon size={28} />
                      )}
                    </div>
                    <div className="mt-card__body">
                      <div className="mt-card__meta">
                        <span className={`mt-side mt-side--${side}`}>
                          {t(side === "opponent" ? "myTeams.ai" : "myTeams.player")}
                        </span>
                        <span>{t("myTeams.updatedLabel", { date: updated })}</span>
                      </div>
                      <h2>{record.name}</h2>
                      <p>
                        {t("myTeams.membersLabel", { count: record.entries.length })}
                        {lead && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>
                              {t("myTeams.leadLabel")} {titleCase(lead.name)}
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                    <a
                      className="mt-btn mt-card__edit"
                      href="#/team"
                      aria-label={editLabel}
                      onClick={(event) => {
                        event.preventDefault();
                        editTeam(record);
                      }}
                    >
                      <PencilIcon size={15} />
                      <span>{t("myTeams.edit")}</span>
                    </a>
                  </article>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
