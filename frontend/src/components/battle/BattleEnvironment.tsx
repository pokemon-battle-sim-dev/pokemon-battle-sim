import { useTranslation } from "react-i18next";
import { weatherName, terrainName } from "../../utils/format";

/**
 * Compact weather/terrain readout for the match strip (unified-preview layout).
 * Short name + optional turn remaining; no full-sentence banner.
 */
export function BattleEnvironment({
  environment,
}: {
  environment: Record<string, unknown>;
}) {
  const { t } = useTranslation();
  const weather = environment?.weather as { name?: string; turns?: number } | undefined;
  const terrain = environment?.terrain as { name?: string; turns?: number } | undefined;
  const trickRoom = environment?.["trick-room"] as number | undefined;

  const weatherText = weather?.name ? weatherName(weather.name) : t("weather.none");
  const terrainText = terrain?.name ? terrainName(terrain.name) : t("terrain.none");

  return (
    <div className="field-condition">
      <span className="condition-icon">☀</span>
      <div>
        <b>{weatherText}</b>
        <small>{t("weather.label") ?? "Weather"}</small>
      </div>
      <span className="strip-divider"></span>
      <span className="condition-icon">⌁</span>
      <div>
        <b>{terrainText}</b>
        <small>{t("terrain.label") ?? "Terrain"}</small>
      </div>
      {trickRoom && trickRoom > 0 ? <small>{t("battle.trickRoom", { turns: trickRoom })}</small> : null}
    </div>
  );
}
