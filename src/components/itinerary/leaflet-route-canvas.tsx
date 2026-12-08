"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import L from "leaflet";
import { createOsmTileLayer } from "@/components/itinerary/osm-tile-layer";
import {
  BOOKING_STATUS_META,
  CATEGORY_META,
  TRIP_PIN_CATEGORY_META,
  type TripPinCategoryValue,
} from "@/lib/constants";
import { buildGoogleMapsUrl } from "@/lib/maps";
import type { DayRoute, MapRouteItem } from "@/lib/route-map";
import type { ItineraryItemWithVotes } from "@/services/itinerary";

export interface MapPinDisplay {
  id: string;
  label: string;
  category: TripPinCategoryValue;
  lat: number;
  lng: number;
  note: string | null;
}

interface LeafletRouteCanvasProps<T extends MapRouteItem = ItineraryItemWithVotes> {
  routes: DayRoute<T>[];
  boundsPoints: Array<[number, number]>;
  initialCenter: { lat: number; lng: number; zoom: number };
  isAllDays: boolean;
  selectedItemId: string | null;
  onSelectItem: (itemId: string) => void;
  onOpenLocalAddress?: (item: T) => void;
  pins?: MapPinDisplay[];
  showPins?: boolean;
  canEditPins?: boolean;
  onDeletePin?: (pinId: string) => void;
}

function createCategoryStampMarkerIcon(params: {
  label: string;
  categoryShort: string;
  categoryCssVar: string;
  dayColor: string;
  isSelected: boolean;
}): L.DivIcon {
  const border = params.isSelected
    ? `2px solid var(--foreground)`
    : `2px solid ${params.dayColor}`;
  const ring = params.isSelected
    ? "box-shadow: 0 0 0 3px color-mix(in srgb, var(--foreground) 28%, transparent), 0 3px 8px rgba(0, 0, 0, 0.28);"
    : "box-shadow: 0 2px 6px rgba(0, 0, 0, 0.24);";
  const minWidth = params.label.length > 2 ? 54 : 44;

  return L.divIcon({
    className: "tabi-leaflet-marker",
    iconSize: [minWidth, 28],
    iconAnchor: [minWidth / 2, 14],
    html: `<div style="min-width:${minWidth}px;height:28px;padding:0 6px;border-radius:6px;background:var(--surface);color:${params.categoryCssVar};border:${border};${ring}display:inline-flex;align-items:center;justify-content:center;gap:4px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;font-weight:700;letter-spacing:-0.02em;cursor:pointer;white-space:nowrap;"><span style="display:inline-block;width:6px;height:6px;border-radius:9999px;background:${params.dayColor};flex-shrink:0;"></span><span>${params.categoryShort}</span><span>${params.label}</span></div>`,
  });
}

function createPersistentPinIcon(params: {
  category: TripPinCategoryValue;
}): L.DivIcon {
  const meta =
    TRIP_PIN_CATEGORY_META[params.category] ?? TRIP_PIN_CATEGORY_META.other;
  return L.divIcon({
    className: "tabi-leaflet-pin-marker",
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<div style="width:28px;height:28px;border-radius:9999px;background:var(--card);color:${meta.cssVar};border:2px dashed ${meta.cssVar};box-shadow:0 2px 6px rgba(0,0,0,0.24);display:flex;align-items:center;justify-content:center;font-family:var(--font-sans);font-size:11px;font-weight:700;cursor:pointer;">${meta.shortCode}</div>`,
  });
}

function buildStopPopupDom<T extends MapRouteItem>(params: {
  dayNumber: number;
  stopNumber: number;
  dayColor: string;
  item: T;
  onOpenLocalAddress?: (item: T) => void;
}): HTMLElement {
  const { item } = params;
  const root = document.createElement("div");
  root.style.minWidth = "190px";
  root.style.maxWidth = "250px";
  root.style.display = "flex";
  root.style.flexDirection = "column";
  root.style.gap = "6px";

  const metaRow = document.createElement("div");
  metaRow.style.display = "flex";
  metaRow.style.flexWrap = "wrap";
  metaRow.style.alignItems = "center";
  metaRow.style.gap = "4px";

  const dayBadge = document.createElement("span");
  dayBadge.textContent = `D${params.dayNumber} · #${params.stopNumber}`;
  dayBadge.style.fontFamily = "ui-monospace,SFMono-Regular,Menlo,monospace";
  dayBadge.style.fontSize = "10px";
  dayBadge.style.fontWeight = "700";
  dayBadge.style.padding = "1px 5px";
  dayBadge.style.borderRadius = "3px";
  dayBadge.style.background = params.dayColor;
  dayBadge.style.color = "#FFFFFF";
  metaRow.appendChild(dayBadge);

  const catMeta = CATEGORY_META[item.category];
  const catBadge = document.createElement("span");
  catBadge.textContent = catMeta.label;
  catBadge.style.fontSize = "10px";
  catBadge.style.fontWeight = "600";
  catBadge.style.padding = "1px 5px";
  catBadge.style.borderRadius = "3px";
  catBadge.style.border = `1px solid ${catMeta.cssVar}`;
  catBadge.style.color = catMeta.cssVar;
  metaRow.appendChild(catBadge);

  const bookingMeta = BOOKING_STATUS_META[item.bookingStatus];
  if (bookingMeta) {
    const statusBadge = document.createElement("span");
    statusBadge.textContent = bookingMeta.label;
    statusBadge.style.fontSize = "10px";
    statusBadge.style.padding = "1px 5px";
    statusBadge.style.borderRadius = "3px";
    statusBadge.style.border = "1px solid var(--border)";
    statusBadge.style.color = "var(--muted-foreground)";
    metaRow.appendChild(statusBadge);
  }

  root.appendChild(metaRow);

  if (item.startTime) {
    const timeEl = document.createElement("div");
    timeEl.textContent = item.endTime
      ? `${item.startTime} – ${item.endTime}`
      : item.startTime;
    timeEl.style.fontFamily = "ui-monospace,SFMono-Regular,Menlo,monospace";
    timeEl.style.fontSize = "11px";
    timeEl.style.color = "var(--muted-foreground)";
    root.appendChild(timeEl);
  }

  const titleEl = document.createElement("div");
  titleEl.textContent = item.title;
  titleEl.style.fontSize = "13px";
  titleEl.style.fontWeight = "700";
  titleEl.style.color = "var(--foreground)";
  titleEl.style.wordBreak = "break-word";
  root.appendChild(titleEl);

  const locationText =
    item.localName?.trim() ||
    item.locationName?.trim() ||
    item.address?.trim() ||
    item.localAddress?.trim();
  if (locationText) {
    const locEl = document.createElement("div");
    locEl.textContent = locationText;
    locEl.style.fontSize = "11px";
    locEl.style.color = "var(--muted-foreground)";
    locEl.style.wordBreak = "break-word";
    root.appendChild(locEl);
  }

  const actionsRow = document.createElement("div");
  actionsRow.style.display = "flex";
  actionsRow.style.flexWrap = "wrap";
  actionsRow.style.gap = "6px";
  actionsRow.style.marginTop = "2px";

  if (params.onOpenLocalAddress) {
    const localsBtn = document.createElement("button");
    localsBtn.type = "button";
    localsBtn.textContent = "開啟問路卡";
    localsBtn.style.fontSize = "11px";
    localsBtn.style.fontWeight = "600";
    localsBtn.style.padding = "3px 8px";
    localsBtn.style.borderRadius = "4px";
    localsBtn.style.border = "1px solid var(--border)";
    localsBtn.style.background = "var(--card)";
    localsBtn.style.color = "var(--foreground)";
    localsBtn.style.cursor = "pointer";
    localsBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      params.onOpenLocalAddress?.(item);
    });
    actionsRow.appendChild(localsBtn);
  }

  const mapsHref = buildGoogleMapsUrl({
    mapUrl: item.mapUrl,
    localAddress: item.localAddress,
    address: item.address,
    locationName: item.locationName,
    lat: item.lat,
    lng: item.lng,
  });
  if (mapsHref) {
    const mapsLink = document.createElement("a");
    mapsLink.href = mapsHref;
    mapsLink.target = "_blank";
    mapsLink.rel = "noopener noreferrer";
    mapsLink.textContent = "Google Maps 導航";
    mapsLink.style.fontSize = "11px";
    mapsLink.style.fontWeight = "600";
    mapsLink.style.padding = "3px 8px";
    mapsLink.style.borderRadius = "4px";
    mapsLink.style.border = "1px solid var(--border)";
    mapsLink.style.background = "var(--card)";
    mapsLink.style.color = "var(--foreground)";
    mapsLink.style.textDecoration = "none";
    actionsRow.appendChild(mapsLink);
  }

  if (actionsRow.childElementCount > 0) {
    root.appendChild(actionsRow);
  }

  return root;
}

function buildPinPopupDom(params: {
  pin: MapPinDisplay;
  canEdit: boolean;
  onDeletePin?: (pinId: string) => void;
}): HTMLElement {
  const { pin } = params;
  const meta =
    TRIP_PIN_CATEGORY_META[pin.category] ?? TRIP_PIN_CATEGORY_META.other;

  const root = document.createElement("div");
  root.style.minWidth = "170px";
  root.style.maxWidth = "230px";
  root.style.display = "flex";
  root.style.flexDirection = "column";
  root.style.gap = "5px";

  const badge = document.createElement("span");
  badge.textContent = `常駐地標 · ${meta.label}`;
  badge.style.alignSelf = "flex-start";
  badge.style.fontSize = "10px";
  badge.style.fontWeight = "600";
  badge.style.padding = "1px 5px";
  badge.style.borderRadius = "3px";
  badge.style.border = `1px dashed ${meta.cssVar}`;
  badge.style.color = meta.cssVar;
  root.appendChild(badge);

  const titleEl = document.createElement("div");
  titleEl.textContent = pin.label;
  titleEl.style.fontSize = "13px";
  titleEl.style.fontWeight = "700";
  titleEl.style.color = "var(--foreground)";
  titleEl.style.wordBreak = "break-word";
  root.appendChild(titleEl);

  if (pin.note) {
    const noteEl = document.createElement("div");
    noteEl.textContent = pin.note;
    noteEl.style.fontSize = "11px";
    noteEl.style.color = "var(--muted-foreground)";
    noteEl.style.wordBreak = "break-word";
    root.appendChild(noteEl);
  }

  const actions = document.createElement("div");
  actions.style.display = "flex";
  actions.style.flexWrap = "wrap";
  actions.style.gap = "6px";
  actions.style.marginTop = "2px";

  const mapsHref = buildGoogleMapsUrl({
    locationName: pin.label,
    lat: pin.lat,
    lng: pin.lng,
  });
  if (mapsHref) {
    const link = document.createElement("a");
    link.href = mapsHref;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Google Maps 導航";
    link.style.fontSize = "11px";
    link.style.fontWeight = "600";
    link.style.padding = "3px 8px";
    link.style.borderRadius = "4px";
    link.style.border = "1px solid var(--border)";
    link.style.background = "var(--card)";
    link.style.color = "var(--foreground)";
    link.style.textDecoration = "none";
    actions.appendChild(link);
  }

  if (params.canEdit && params.onDeletePin) {
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.textContent = "刪除地標";
    delBtn.style.fontSize = "11px";
    delBtn.style.fontWeight = "600";
    delBtn.style.padding = "3px 8px";
    delBtn.style.borderRadius = "4px";
    delBtn.style.border = "1px solid var(--destructive)";
    delBtn.style.background = "var(--card)";
    delBtn.style.color = "var(--destructive)";
    delBtn.style.cursor = "pointer";
    delBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      params.onDeletePin?.(pin.id);
    });
    actions.appendChild(delBtn);
  }

  root.appendChild(actions);
  return root;
}

export function LeafletRouteCanvas<T extends MapRouteItem = ItineraryItemWithVotes>({
  routes,
  boundsPoints,
  initialCenter,
  isAllDays,
  selectedItemId,
  onSelectItem,
  onOpenLocalAddress,
  pins = [],
  showPins = true,
  canEditPins = false,
  onDeletePin,
}: LeafletRouteCanvasProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const markerMapRef = useRef<Map<string, L.Marker>>(new Map());
  const onSelectItemRef = useRef(onSelectItem);
  const onOpenLocalAddressRef = useRef(onOpenLocalAddress);
  const onDeletePinRef = useRef(onDeletePin);
  const lastFitKeyRef = useRef<string>("");

  onSelectItemRef.current = onSelectItem;
  onOpenLocalAddressRef.current = onOpenLocalAddress;
  onDeletePinRef.current = onDeletePin;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const map = L.map(container, {
      center: [initialCenter.lat, initialCenter.lng],
      zoom: initialCenter.zoom,
      zoomControl: true,
    });

    createOsmTileLayer().addTo(map);

    const layerGroup = L.layerGroup().addTo(map);
    const markerMap = markerMapRef.current;
    mapRef.current = map;
    layerGroupRef.current = layerGroup;

    const rafId = window.requestAnimationFrame(() => {
      map.invalidateSize();
    });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize();
      });
      resizeObserver.observe(container);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      markerMap.clear();
      layerGroup.clearLayers();
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
      lastFitKeyRef.current = "";
    };
  }, [initialCenter.lat, initialCenter.lng, initialCenter.zoom]);

  useEffect(() => {
    const map = mapRef.current;
    const layerGroup = layerGroupRef.current;
    if (!map || !layerGroup) {
      return;
    }

    layerGroup.clearLayers();
    markerMapRef.current.clear();

    for (const route of routes) {
      if (route.polylinePoints.length >= 2) {
        L.polyline(route.polylinePoints, {
          color: route.color,
          weight: 3,
          opacity: 0.85,
        }).addTo(layerGroup);
      }

      for (const stop of route.pinnedStops) {
        const label = isAllDays
          ? `D${stop.dayNumber}·${stop.stopNumber}`
          : String(stop.stopNumber);
        const categoryMeta =
          CATEGORY_META[stop.item.category] ?? CATEGORY_META.other;
        const categoryShort = categoryMeta.label.slice(0, 1);

        const marker = L.marker([stop.lat, stop.lng], {
          icon: createCategoryStampMarkerIcon({
            label,
            categoryShort,
            categoryCssVar: categoryMeta.cssVar,
            dayColor: stop.dayColor,
            isSelected: stop.item.id === selectedItemId,
          }),
          zIndexOffset: stop.item.id === selectedItemId ? 500 : stop.stopNumber,
        });

        const tooltipNode = document.createElement("span");
        tooltipNode.textContent = stop.item.title;
        marker.bindTooltip(tooltipNode, {
          direction: "top",
          offset: [0, -14],
        });

        marker.bindPopup(() =>
          buildStopPopupDom({
            dayNumber: stop.dayNumber,
            stopNumber: stop.stopNumber,
            dayColor: stop.dayColor,
            item: stop.item,
            onOpenLocalAddress: (target) =>
              onOpenLocalAddressRef.current?.(target),
          }),
        );

        marker.on("click", () => {
          onSelectItemRef.current(stop.item.id);
        });

        marker.addTo(layerGroup);
        markerMapRef.current.set(stop.item.id, marker);
      }
    }

    const effectiveBoundsPoints: Array<[number, number]> = [...boundsPoints];
    if (showPins) {
      for (const pin of pins) {
        const pinMarker = L.marker([pin.lat, pin.lng], {
          icon: createPersistentPinIcon({ category: pin.category }),
          zIndexOffset: 250,
        });

        const tooltipNode = document.createElement("span");
        tooltipNode.textContent = `${TRIP_PIN_CATEGORY_META[pin.category]?.label ?? "地標"}：${pin.label}`;
        pinMarker.bindTooltip(tooltipNode, {
          direction: "top",
          offset: [0, -14],
        });

        pinMarker.bindPopup(() =>
          buildPinPopupDom({
            pin,
            canEdit: canEditPins,
            onDeletePin: (id) => onDeletePinRef.current?.(id),
          }),
        );

        pinMarker.addTo(layerGroup);
        if (boundsPoints.length === 0) {
          effectiveBoundsPoints.push([pin.lat, pin.lng]);
        }
      }
    }

    const fitKey = effectiveBoundsPoints
      .map(([lat, lng]) => `${lat},${lng}`)
      .join("|");
    if (fitKey !== lastFitKeyRef.current) {
      lastFitKeyRef.current = fitKey;
      if (effectiveBoundsPoints.length === 1) {
        const only = effectiveBoundsPoints[0]!;
        map.setView([only[0], only[1]], 14, { animate: false });
      } else if (effectiveBoundsPoints.length > 1) {
        map.fitBounds(L.latLngBounds(effectiveBoundsPoints), {
          padding: [36, 36],
          maxZoom: 15,
          animate: false,
        });
      } else {
        map.setView([initialCenter.lat, initialCenter.lng], initialCenter.zoom, {
          animate: false,
        });
      }
    }
  }, [
    routes,
    boundsPoints,
    initialCenter,
    isAllDays,
    selectedItemId,
    pins,
    showPins,
    canEditPins,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedItemId) {
      return;
    }

    const marker = markerMapRef.current.get(selectedItemId);
    if (marker) {
      map.panTo(marker.getLatLng(), { animate: true });
    }
  }, [selectedItemId]);

  return (
    <div className="tabi-leaflet-root relative z-0 isolate h-[360px] w-full overflow-hidden rounded-md border border-border bg-card sm:h-[460px]">
      <div
        ref={containerRef}
        data-testid="leaflet-route-canvas"
        className="h-full w-full"
        aria-label="OpenStreetMap 每日行程路線地圖"
      />
    </div>
  );
}
