import { useTranslation } from "react-i18next";
import { weatherName, terrainName } from "../../utils/format";
import {
  CompassIcon,
  MoonIcon,
  RainIcon,
  SnowflakeIcon,
  SparklesIcon,
  SunIcon,
  WindIcon,
  ZapIcon,
} from "../Icons";

function WeatherGlyph({ name }: { name?: string }) {
  switch (name) {
    case "rain":
      return <RainIcon size={16} />;
    case "sandstorm":
      return <WindIcon size={16} />;
    case "hail":
    case "snow":
      return <SnowflakeIcon size={16} />;
    case "shadow-sky":
      return <MoonIcon size={16} />;
    default:
      return <SunIcon size={16} />;
  }
}

function TerrainGlyph({ name }: { name?: string }) {
  switch (name) {
    case "electric":
      return <ZapIcon size={16} />;
    case "grassy":
    case "misty":
    case "psychic":
      return <SparklesIcon size={16} />;
    default:
      return <CompassIcon size={16} />;
  }
}

/**
 * Compact weather/terrain readout for the match strip.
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
      <div className="condition-pair">
        <span className="condition-icon">
          <WeatherGlyph name={weather?.name} />
        </span>
        <div>
          <b>
            {weatherText}
            {weather?.turns ? ` ${t("battle.turnsLeft", { turns: weather.turns })}` : ""}
          </b>
          <small>{t("weather.label")}</small>
        </div>
      </div>

      <span className="strip-divider" aria-hidden="true" />

      <div className="condition-pair">
        <span className="condition-icon">
          <TerrainGlyph name={terrain?.name} />
        </span>
        <div>
          <b>
            {terrainText}
            {terrain?.turns ? ` ${t("battle.turnsLeft", { turns: terrain.turns })}` : ""}
          </b>
          <small>{t("terrain.label")}</small>
        </div>
      </div>

      {trickRoom && trickRoom > 0 ? (
        <span className="trick-room-pill">{t("battle.trickRoom", { turns: trickRoom })}</span>
      ) : null}
    </div>
  );
}
