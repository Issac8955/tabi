"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { Compass, Eraser, MapPin } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { COMMON_CURRENCIES, COMMON_TIMEZONES } from "@/lib/constants";
import { calculateTripDayCount, isValidIsoDate } from "@/lib/date";
import {
  isValidCoordinates,
  parseCoordinatesFromGoogleMapsUrl,
} from "@/lib/maps";
import { getInitialCenterForTimezone } from "@/lib/route-map";

const DynamicCoordinatePicker = dynamic(
  () =>
    import("@/components/itinerary/leaflet-coordinate-picker").then(
      (mod) => mod.LeafletCoordinatePicker,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[200px] w-full items-center justify-center rounded-md border border-border bg-card font-mono text-xs text-muted-foreground">
        正在載入地圖選點…
      </div>
    ),
  },
);

export interface TripFormValues {
  title: string;
  destination: string;
  startDate: string;
  endDate: string;
  timezone: string;
  baseCurrency: string;
  centerLat: string;
  centerLng: string;
}

export function buildTripCenterPayload(values: TripFormValues): {
  ok: true;
  centerLat: number | null;
  centerLng: number | null;
} | { ok: false; message: string } {
  const latStr = values.centerLat.trim();
  const lngStr = values.centerLng.trim();

  if ((latStr.length > 0) !== (lngStr.length > 0)) {
    return {
      ok: false,
      message: "目的地中心緯度與經度必須同時填寫或同時留空",
    };
  }

  if (latStr.length === 0) {
    return { ok: true, centerLat: null, centerLng: null };
  }

  const lat = Number(latStr);
  const lng = Number(lngStr);
  if (!isValidCoordinates(lat, lng)) {
    return {
      ok: false,
      message: "目的地中心經緯度數值無效（緯度 -90 至 90、經度 -180 至 180）",
    };
  }

  return { ok: true, centerLat: lat, centerLng: lng };
}

interface TripFormFieldsProps {
  idPrefix: string;
  values: TripFormValues;
  disabled?: boolean;
  onChange: (next: TripFormValues) => void;
}

export function getComputedDayCount(
  startDate: string,
  endDate: string,
): number | null {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
    return null;
  }
  return calculateTripDayCount(startDate, endDate);
}

export function TripFormFields({
  idPrefix,
  values,
  disabled = false,
  onChange,
}: TripFormFieldsProps) {
  const [showCenterPicker, setShowCenterPicker] = useState(false);
  const [centerMapUrl, setCenterMapUrl] = useState("");
  const dayCount = getComputedDayCount(values.startDate, values.endDate);
  const isInvalidRange = dayCount !== null && dayCount < 1;

  const trimmedLat = values.centerLat.trim();
  const trimmedLng = values.centerLng.trim();
  const parsedLat = trimmedLat.length > 0 ? Number(trimmedLat) : null;
  const parsedLng = trimmedLng.length > 0 ? Number(trimmedLng) : null;
  const hasValidCenter = isValidCoordinates(parsedLat, parsedLng);

  function handleExtractCenterUrl() {
    const coords = parseCoordinatesFromGoogleMapsUrl(centerMapUrl);
    if (!coords) {
      toast.error("未能從連結擷取座標，請貼含經緯度之 Google Maps / OSM 網址");
      return;
    }
    onChange({
      ...values,
      centerLat: String(coords.lat),
      centerLng: String(coords.lng),
    });
    toast.success("已擷取目的地中心座標");
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-title`}>旅程名稱</Label>
        <Input
          id={`${idPrefix}-title`}
          type="text"
          placeholder="例如：東京五日賞櫻"
          maxLength={100}
          required
          disabled={disabled}
          value={values.title}
          onChange={(e) => onChange({ ...values, title: e.target.value })}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-destination`}>目的地</Label>
        <Input
          id={`${idPrefix}-destination`}
          type="text"
          placeholder="例如：東京・日本"
          maxLength={100}
          required
          disabled={disabled}
          value={values.destination}
          onChange={(e) =>
            onChange({ ...values, destination: e.target.value })
          }
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-start-date`}>出發日期</Label>
          <Input
            id={`${idPrefix}-start-date`}
            type="date"
            required
            disabled={disabled}
            className="font-mono tabular-nums"
            value={values.startDate}
            onChange={(e) =>
              onChange({ ...values, startDate: e.target.value })
            }
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor={`${idPrefix}-end-date`}>回程日期</Label>
            {dayCount !== null && dayCount >= 1 ? (
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                共 {dayCount} 天
              </span>
            ) : null}
          </div>
          <Input
            id={`${idPrefix}-end-date`}
            type="date"
            required
            disabled={disabled}
            min={values.startDate || undefined}
            className="font-mono tabular-nums"
            value={values.endDate}
            onChange={(e) => onChange({ ...values, endDate: e.target.value })}
          />
        </div>
      </div>

      {isInvalidRange ? (
        <p role="alert" className="text-xs text-destructive">
          回程日期不可早於出發日期。
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-timezone`}>目的地時區</Label>
          <Select
            disabled={disabled}
            value={values.timezone}
            onValueChange={(timezone) => onChange({ ...values, timezone })}
          >
            <SelectTrigger id={`${idPrefix}-timezone`}>
              <SelectValue placeholder="選擇時區" />
            </SelectTrigger>
            <SelectContent>
              {COMMON_TIMEZONES.map((tz) => (
                <SelectItem key={tz.value} value={tz.value}>
                  {tz.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-currency`}>基準貨幣</Label>
          <Select
            disabled={disabled}
            value={values.baseCurrency}
            onValueChange={(baseCurrency) =>
              onChange({ ...values, baseCurrency })
            }
          >
            <SelectTrigger id={`${idPrefix}-currency`}>
              <SelectValue placeholder="選擇貨幣" />
            </SelectTrigger>
            <SelectContent>
              {COMMON_CURRENCIES.map((currency) => (
                <SelectItem key={currency.value} value={currency.value}>
                  {currency.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-2.5 rounded-md border border-border bg-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
              目的地中心座標（可選）
            </p>
            <p className="text-[11px] text-muted-foreground">
              當日無景點座標時，作為天氣預報與路線地圖預設中心。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant={showCenterPicker ? "default" : "outline"}
              size="sm"
              disabled={disabled}
              onClick={() => setShowCenterPicker((prev) => !prev)}
              className="h-7 px-2.5 text-xs"
            >
              <MapPin className="h-3 w-3" aria-hidden="true" />
              <span>{showCenterPicker ? "收起地圖選點" : "地圖點選定位"}</span>
            </Button>
            {trimmedLat.length > 0 || trimmedLng.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled}
                onClick={() =>
                  onChange({ ...values, centerLat: "", centerLng: "" })
                }
                className="h-7 px-2 text-xs text-muted-foreground"
              >
                <Eraser className="h-3 w-3" aria-hidden="true" />
                <span>清除</span>
              </Button>
            ) : null}
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id={`${idPrefix}-center-map-url`}
            type="url"
            placeholder="貼上含經緯度之 Google Maps / OSM 網址快速擷取"
            disabled={disabled}
            className="bg-surface text-xs"
            value={centerMapUrl}
            onChange={(e) => setCenterMapUrl(e.target.value)}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || centerMapUrl.trim().length === 0}
            onClick={handleExtractCenterUrl}
            className="shrink-0 bg-surface text-xs"
          >
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            <span>擷取座標</span>
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label htmlFor={`${idPrefix}-center-lat`} className="text-xs">
              中心緯度（Lat）
            </Label>
            <Input
              id={`${idPrefix}-center-lat`}
              type="number"
              step="any"
              min={-90}
              max={90}
              placeholder="43.0618"
              disabled={disabled}
              className="bg-surface font-mono text-xs tabular-nums"
              value={values.centerLat}
              onChange={(e) =>
                onChange({ ...values, centerLat: e.target.value })
              }
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor={`${idPrefix}-center-lng`} className="text-xs">
              中心經度（Lng）
            </Label>
            <Input
              id={`${idPrefix}-center-lng`}
              type="number"
              step="any"
              min={-180}
              max={180}
              placeholder="141.3545"
              disabled={disabled}
              className="bg-surface font-mono text-xs tabular-nums"
              value={values.centerLng}
              onChange={(e) =>
                onChange({ ...values, centerLng: e.target.value })
              }
            />
          </div>
        </div>

        {showCenterPicker ? (
          <DynamicCoordinatePicker
            lat={hasValidCenter ? parsedLat : null}
            lng={hasValidCenter ? parsedLng : null}
            defaultCenter={getInitialCenterForTimezone(values.timezone)}
            onChange={({ lat, lng }) =>
              onChange({
                ...values,
                centerLat: String(lat),
                centerLng: String(lng),
              })
            }
          />
        ) : null}
      </div>
    </div>
  );
}
