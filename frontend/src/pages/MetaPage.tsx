// Catalog-backed Meta & Tournaments Hub (Desktop & Mobile responsive).

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PokedexCatalog } from "../types";
import { useTeamBuilder } from "../store/teamBuilder";
import { offlineBuildStandardPokemon } from "../utils/offlineBuilder";
import { titleCase } from "../utils/format";
import { getPokemonImage } from "../utils/pokemonAssets";
import { TypeIcon } from "../components/TypeIcon";
import { ArrowRightIcon, CheckIcon, SparklesIcon, TrophyIcon } from "../components/Icons";

interface MetaCore {
  id: string;
  nameEn: string;
  nameZh: string;
  archetype: string;
  species: string[];
}

const META_CORES: MetaCore[] = [
  {
    id: "kanto-fgs",
    nameEn: "Classic Fire-Water-Grass Core",
    nameZh: "经典水火草联防核心",
    archetype: "Balanced Offense",
    species: ["charizard", "blastoise", "venusaur", "pikachu", "gengar", "dragonite"],
  },
  {
    id: "rain-tempo",
    nameEn: "Rain & Swift Swim Tempo",
    nameZh: "雨天高速压制体系",
    archetype: "Weather Hyper Offense",
    species: ["pelipper", "kingdra", "swampert", "zapdos", "ferrothorn", "scizor"],
  },
  {
    id: "trick-room-bulky",
    nameEn: "Bulky Trick Room & Priority",
    nameZh: "空间重炮与先制收割",
    archetype: "Trick Room",
    species: ["snorlax", "alakazam", "machamp", "lapras", "gengar", "arcanine"],
  },
];

interface TournamentCup {
  id: string;
  titleEn: string;
  titleZh: string;
  format: string;
  status: "Open" | "Upcoming";
  players: number;
}

const TOURNAMENTS: TournamentCup[] = [
  {
    id: "cup-lv50-open",
    titleEn: "Season 1 · Lv.50 Singles Open",
    titleZh: "S1 · 50级单打公开赛",
    format: "6v6 Singles · BO3",
    status: "Open",
    players: 32,
  },
  {
    id: "cup-mcts-challenge",
    titleEn: "MCTS Tactician Invitational",
    titleZh: "MCTS 战术大师邀请赛",
    format: "No-Legendaries · BO3",
    status: "Open",
    players: 16,
  },
  {
    id: "cup-kanto-classic",
    titleEn: "Kanto 151 Retro Cup",
    titleZh: "关都 151 经典杯",
    format: "Gen 1 Dex · BO1",
    status: "Upcoming",
    players: 64,
  },
];

export function MetaPage({
  catalog,
  onOpenBuilder,
  onOpenBattle,
}: {
  catalog: PokedexCatalog | null;
  onOpenBuilder: () => void;
  onOpenBattle: () => void;
}) {
  const { i18n } = useTranslation();
  const isZh = i18n?.language?.startsWith("zh") ?? false;
  const { team, replaceTeam, setLinkedTeam } = useTeamBuilder();
  const [registeredIds, setRegisteredIds] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const topBstSpecies = useMemo(() => {
    if (!catalog) return [];
    return Object.values(catalog.pokemon)
      .map((p) => ({
        name: p.name,
        types: p.types,
        bst: Object.values(p.stats ?? {}).reduce((a, b) => a + b, 0),
        speed: p.stats?.speed ?? 0,
      }))
      .sort((a, b) => b.bst - a.bst)
      .slice(0, 8);
  }, [catalog]);

  const loadCore = (core: MetaCore) => {
    if (!catalog) return;
    const valid = core.species.filter((sp) => Boolean(catalog.pokemon[sp]));
    const entries = valid.map((sp) => ({
      id: crypto.randomUUID(),
      pokemon: offlineBuildStandardPokemon(catalog, sp, 50),
    }));
    replaceTeam(entries, "player");
    setLinkedTeam(null, isZh ? core.nameZh : core.nameEn, "player");
    setNotice(
      isZh
        ? `已将「${core.nameZh}」载入你的当前队伍`
        : `Loaded "${core.nameEn}" into your active squad`
    );
  };

  return (
    <div className="app flex flex-col gap-5 pb-24 lg:pb-8">
      <section className="rounded-3xl border border-border bg-surface-raised p-5 shadow-lg sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 font-display text-2xs font-semibold uppercase tracking-[0.14em] text-primary-text">
              <TrophyIcon size={13} />
              <span>{isZh ? "环境分析与赛事" : "Meta & Tournaments"}</span>
            </div>
            <h2 className="m-0 mt-2.5 font-heading text-2xl font-semibold text-fg sm:text-3xl">
              {isZh ? "主流构筑模板与官方锦标赛" : "Competitive Meta Snapshot & Cups"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onOpenBattle}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-on-primary sm:w-auto"
          >
            <span>{isZh ? "前往对战竞技场" : "Enter Battle Arena"}</span>
            <ArrowRightIcon size={14} />
          </button>
        </div>
      </section>

      {notice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-primary/30 bg-primary-soft px-4 py-2.5 text-sm font-medium text-primary-text"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={onOpenBuilder}
            className="rounded-xl bg-primary px-3 py-1 text-xs font-semibold text-on-primary"
          >
            {isZh ? "去组队页查看" : "Open Team Builder"}
          </button>
        </div>
      )}

      {/* Tournaments */}
      <section className="flex flex-col gap-3">
        <h3 className="m-0 font-heading text-lg font-semibold text-fg">
          {isZh ? "开放报名的锦标赛" : "Active & Upcoming Tournaments"}
        </h3>
        <div className="grid gap-4 md:grid-cols-3">
          {TOURNAMENTS.map((cup) => {
            const joined = registeredIds.includes(cup.id);
            return (
              <article
                key={cup.id}
                className="flex flex-col justify-between gap-3 rounded-3xl border border-border bg-surface-raised p-4 shadow-md"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-2xs font-bold ${
                        cup.status === "Open"
                          ? "bg-success/15 text-success"
                          : "bg-surface text-fg-secondary"
                      }`}
                    >
                      {cup.status}
                    </span>
                    <span className="text-2xs font-semibold text-fg-secondary">
                      {cup.players} {isZh ? "席位" : "slots"}
                    </span>
                  </div>
                  <h4 className="m-0 mt-2 font-heading text-base font-semibold text-fg">
                    {isZh ? cup.titleZh : cup.titleEn}
                  </h4>
                  <p className="m-0 mt-1 text-xs text-fg-secondary">{cup.format}</p>
                </div>
                <button
                  type="button"
                  disabled={cup.status !== "Open" || joined || team.length === 0}
                  onClick={() => setRegisteredIds((prev) => [...prev, cup.id])}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold ${
                    joined
                      ? "border border-success/40 bg-success/10 text-success"
                      : "bg-primary text-on-primary disabled:opacity-50"
                  }`}
                >
                  {joined && <CheckIcon size={13} />}
                  <span>
                    {joined
                      ? isZh
                        ? "已报名当前阵容"
                        : "Registered"
                      : team.length === 0
                        ? isZh
                          ? "需先组建队伍"
                          : "Build a squad first"
                        : isZh
                          ? "使用当前队伍报名"
                          : "Register Active Squad"}
                  </span>
                </button>
              </article>
            );
          })}
        </div>
      </section>

      {/* Sample Meta Cores */}
      <section className="flex flex-col gap-3">
        <h3 className="m-0 font-heading text-lg font-semibold text-fg">
          {isZh ? "热门示范队伍（一键载入）" : "Featured Meta Squads"}
        </h3>
        <div className="grid gap-4 lg:grid-cols-3">
          {META_CORES.map((core) => (
            <article
              key={core.id}
              className="flex flex-col justify-between gap-3 rounded-3xl border border-border bg-surface-raised p-4 shadow-md"
            >
              <div>
                <span className="text-2xs font-bold uppercase tracking-wider text-primary-text">
                  {core.archetype}
                </span>
                <h4 className="m-0 mt-1 font-heading text-base font-semibold text-fg">
                  {isZh ? core.nameZh : core.nameEn}
                </h4>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {core.species.map((sp) => (
                    <div
                      key={sp}
                      className="flex flex-col items-center gap-1 rounded-xl border border-border bg-surface p-2 text-center"
                    >
                      <img
                        src={getPokemonImage(sp, "thumb")}
                        alt={sp}
                        className="h-9 w-9 object-contain"
                      />
                      <span className="w-full truncate text-2xs font-semibold text-fg">
                        {titleCase(sp)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <button
                type="button"
                disabled={!catalog}
                onClick={() => loadCore(core)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-semibold text-fg hover:bg-surface-hover"
              >
                <SparklesIcon size={13} />
                <span>{isZh ? "一键载入到我的队伍" : "Load Into My Squad"}</span>
              </button>
            </article>
          ))}
        </div>
      </section>

      {/* Top BST Power Rankings */}
      {topBstSpecies.length > 0 && (
        <section className="flex flex-col gap-3">
          <h3 className="m-0 font-heading text-lg font-semibold text-fg">
            {isZh ? "图鉴高种族值焦点" : "High-BST Meta Threats"}
          </h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {topBstSpecies.map((mon) => (
              <div
                key={mon.name}
                className="flex items-center gap-2.5 rounded-2xl border border-border bg-surface-raised p-3"
              >
                <img
                  src={getPokemonImage(mon.name, "thumb")}
                  alt={mon.name}
                  className="h-10 w-10 shrink-0 object-contain"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-bold text-fg">{titleCase(mon.name)}</div>
                  <div className="mt-0.5 flex items-center gap-1 text-2xs text-fg-secondary">
                    <span>BST {mon.bst}</span>
                    {mon.types.slice(0, 2).map((tp) => (
                      <TypeIcon key={tp} type={tp} size={11} />
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
