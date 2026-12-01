// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
const WEATHER_LABELS: Record<string, string> = {
  sun: "☀️ 晴天",
  rain: "🌧️ 雨天",
  sandstorm: "🏜️ 沙暴",
  hail: "❄️ 冰雹",
  snow: "🌨️ 下雪",
  "shadow-sky": "🌑 暗影天空",
};

const TERRAIN_LABELS: Record<string, string> = {
  electric: "⚡ 电气场地",
  grassy: "🌿 青草场地",
  misty: "🌫️ 薄雾场地",
  psychic: "🔮 精神场地",
};

export function BattleEnvironment({
  environment,
}: {
  environment: Record<string, unknown>;
}) {
  const weather = environment?.weather as { name?: string; turns?: number } | undefined;
  const terrain = environment?.terrain as { name?: string; turns?: number } | undefined;
  const trickRoom = environment?.["trick-room"] as number | undefined;

  const weatherText =
    weather?.name
      ? (WEATHER_LABELS[weather.name] ?? weather.name) +
        (weather.turns ? `（剩余 ${weather.turns} 回合）` : "")
      : "无（Clear）";
  const terrainText =
    terrain?.name
      ? (TERRAIN_LABELS[terrain.name] ?? terrain.name) +
        (terrain.turns ? `（剩余 ${terrain.turns} 回合）` : "")
      : "无（None）";

  return (
    <div className="env-banner">
      🌦️ 战场环境 · 天气：{weatherText}　·　场地：{terrainText}
      {trickRoom && trickRoom > 0 ? `　·　🔁 戏法空间（剩余 ${trickRoom} 回合）` : ""}
    </div>
  );
}
