"use client";

import {
  AlertTriangle,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Snowflake,
  Sun,
  Sunrise,
  Sunset,
  Wind,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { DayWeatherForecast, WeatherConditionKind } from "@/lib/weather";

interface DayWeatherStripProps {
  weather?: DayWeatherForecast | null;
  loading?: boolean;
  offline?: boolean;
  dayNumber?: number;
  onJumpToPlanB?: () => void;
  compact?: boolean;
}

function WeatherConditionIcon({
  kind,
  className,
}: {
  kind: WeatherConditionKind;
  className?: string;
}) {
  switch (kind) {
    case "clear":
      return <Sun className={className} aria-hidden="true" />;
    case "cloudy":
      return <Cloud className={className} aria-hidden="true" />;
    case "fog":
      return <CloudFog className={className} aria-hidden="true" />;
    case "rain":
    case "freezing":
      return <CloudRain className={className} aria-hidden="true" />;
    case "snow":
      return <CloudSnow className={className} aria-hidden="true" />;
    case "blizzard":
      return <Snowflake className={className} aria-hidden="true" />;
    case "storm":
      return <CloudLightning className={className} aria-hidden="true" />;
    default:
      return <Cloud className={className} aria-hidden="true" />;
  }
}

export function DayWeatherStrip({
  weather,
  loading = false,
  offline = false,
  dayNumber,
  onJumpToPlanB,
  compact = false,
}: DayWeatherStripProps) {
  if (offline && !weather) {
    return (
      <div
        data-testid={
          dayNumber ? `day-weather-offline-${dayNumber}` : "day-weather-offline"
        }
        className="border-t border-dashed border-border bg-card/60 px-4 py-2 font-mono text-[11px] text-muted-foreground"
      >
        離線模式（暫無即時天氣數據，行程瀏覽不受影響）
      </div>
    );
  }

  if (loading && !weather) {
    return (
      <div className="border-t border-dashed border-border bg-card/60 px-4 py-2 font-mono text-[11px] text-muted-foreground">
        正在讀取當地氣象預報…
      </div>
    );
  }

  if (!weather) {
    return null;
  }

  if (weather.status === "no_coordinates") {
    return (
      <div
        data-testid={`day-weather-strip-${weather.dayNumber}`}
        className="border-t border-dashed border-border bg-card/60 px-4 py-2 font-mono text-[11px] text-muted-foreground"
      >
        尚未設定當日景點或旅程中心座標，暫無天氣預報（可於旅程設定補齊目的地座標）。
      </div>
    );
  }

  if (weather.status === "unavailable") {
    return (
      <div
        data-testid={`day-weather-strip-${weather.dayNumber}`}
        className="border-t border-dashed border-border bg-card/60 px-4 py-2 font-mono text-[11px] text-muted-foreground"
      >
        暫時無法取得 Open-Meteo 天氣資料（行程操作不受影響）。
      </div>
    );
  }

  const showSnowMetrics =
    weather.isSnow ||
    (weather.snowfallCm !== null && weather.snowfallCm > 0) ||
    (weather.snowDepthCm !== null && weather.snowDepthCm > 0);

  const maxWind = weather.windGustsMaxKmh ?? weather.windSpeedMaxKmh;

  return (
    <div
      data-testid={`day-weather-strip-${weather.dayNumber}`}
      className={cn(
        "border-t border-dashed border-border bg-card/75 px-4 py-2.5",
        compact && "px-3.5 py-2",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
            <WeatherConditionIcon
              kind={weather.weatherKind}
              className="h-4 w-4 shrink-0 text-[color:var(--stamp-flight)]"
            />
            <span>{weather.weatherLabel ?? "天氣"}</span>
          </span>

          {weather.tempMinC !== null && weather.tempMaxC !== null ? (
            <span className="font-mono text-xs font-semibold text-foreground tabular-nums">
              {Math.round(weather.tempMinC)}°–{Math.round(weather.tempMaxC)}°C
            </span>
          ) : null}

          {weather.apparentTempMinC !== null &&
          weather.apparentTempMaxC !== null ? (
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              體感 {Math.round(weather.apparentTempMinC)}°–
              {Math.round(weather.apparentTempMaxC)}°C
            </span>
          ) : null}

          {showSnowMetrics ? (
            <span
              style={{
                color: "var(--stamp-flight)",
                borderColor:
                  "color-mix(in srgb, var(--stamp-flight) 40%, transparent)",
                backgroundColor:
                  "color-mix(in srgb, var(--stamp-flight) 12%, transparent)",
              }}
              className="inline-flex flex-wrap items-center gap-1.5 rounded-sm border px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums"
            >
              <Snowflake className="h-3 w-3 shrink-0" aria-hidden="true" />
              {weather.snowfallCm !== null ? (
                <span>降雪 {weather.snowfallCm.toFixed(1)} cm</span>
              ) : null}
              {weather.snowDepthCm !== null ? (
                <span>· 積雪 {weather.snowDepthCm.toFixed(1)} cm</span>
              ) : null}
            </span>
          ) : null}

          {maxWind !== null ? (
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground tabular-nums">
              <Wind className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>陣風 {Math.round(maxWind)} km/h</span>
            </span>
          ) : null}

          {weather.precipitationProbabilityMax !== null ? (
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              降水 {Math.round(weather.precipitationProbabilityMax)}%
            </span>
          ) : null}

          {weather.sunrise && weather.sunset ? (
            <span className="inline-flex items-center gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
              <span className="inline-flex items-center gap-1">
                <Sunrise className="h-3 w-3 shrink-0" aria-hidden="true" />
                {weather.sunrise}
              </span>
              <span className="inline-flex items-center gap-1">
                <Sunset className="h-3 w-3 shrink-0" aria-hidden="true" />
                {weather.sunset}
              </span>
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {offline ? (
            <span className="inline-flex items-center rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              離線快取
            </span>
          ) : null}

          {weather.isHistoricalReference ? (
            <span
              data-testid={`weather-historical-badge-${weather.dayNumber}`}
              style={{
                color: "var(--stamp-other)",
                borderColor:
                  "color-mix(in srgb, var(--stamp-other) 40%, transparent)",
                backgroundColor:
                  "color-mix(in srgb, var(--stamp-other) 12%, transparent)",
              }}
              className="inline-flex items-center rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-medium"
              title={
                weather.referenceDate
                  ? `距今超過 16 日，顯示去年同期（${weather.referenceDate}）實測紀錄作為參考`
                  : "去年同期歷史參考"
              }
            >
              去年同期參考
            </span>
          ) : null}

          {weather.planBRecommended ? (
            <button
              type="button"
              data-testid={`weather-planb-alert-${weather.dayNumber}`}
              onClick={onJumpToPlanB}
              title={weather.planBReasons.join("、")}
              style={{
                color: "var(--stamp-attraction)",
                borderColor:
                  "color-mix(in srgb, var(--stamp-attraction) 45%, transparent)",
                backgroundColor:
                  "color-mix(in srgb, var(--stamp-attraction) 14%, transparent)",
              }}
              className={cn(
                "inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 font-mono text-[11px] font-semibold transition-opacity",
                onJumpToPlanB ? "cursor-pointer hover:opacity-85" : "cursor-default",
              )}
            >
              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>建議留意 Plan B</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
