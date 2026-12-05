"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import L from "leaflet";
import type { DayRoute } from "@/lib/route-map";

interface LeafletRouteCanvasProps {
  routes: DayRoute[];
  boundsPoints: Array<[number, number]>;
  initialCenter: { lat: number; lng: number; zoom: number };
  isAllDays: boolean;
  selectedItemId: string | null;
  onSelectItem: (itemId: string) => void;
}

function createPinMarkerIcon(params: {
  label: string;
  color: string;
  isSelected: boolean;
}): L.DivIcon {
  const border = params.isSelected
    ? "2px solid #181715"
    : "2px solid #FFFFFF";
  const ring = params.isSelected
    ? "box-shadow: 0 0 0 3px rgba(24, 23, 21, 0.25), 0 3px 8px rgba(24, 23, 21, 0.28);"
    : "box-shadow: 0 2px 6px rgba(24, 23, 21, 0.24);";
  const minWidth = params.label.length > 2 ? 38 : 28;

  return L.divIcon({
    className: "tabi-leaflet-marker",
    iconSize: [minWidth, 28],
    iconAnchor: [minWidth / 2, 14],
    html: `<div style="min-width:${minWidth}px;height:28px;padding:0 6px;border-radius:6px;background:${params.color};color:#FFFFFF;border:${border};${ring}display:flex;align-items:center;justify-content:center;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;font-weight:700;letter-spacing:-0.02em;cursor:pointer;">${params.label}</div>`,
  });
}

export function LeafletRouteCanvas({
  routes,
  boundsPoints,
  initialCenter,
  isAllDays,
  selectedItemId,
  onSelectItem,
}: LeafletRouteCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const markerMapRef = useRef<Map<string, L.Marker>>(new Map());
  const onSelectItemRef = useRef(onSelectItem);
  const lastFitKeyRef = useRef<string>("");

  onSelectItemRef.current = onSelectItem;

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

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map);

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

        const marker = L.marker([stop.lat, stop.lng], {
          icon: createPinMarkerIcon({
            label,
            color: stop.dayColor,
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

        marker.on("click", () => {
          onSelectItemRef.current(stop.item.id);
        });

        marker.addTo(layerGroup);
        markerMapRef.current.set(stop.item.id, marker);
      }
    }

    const fitKey = boundsPoints.map(([lat, lng]) => `${lat},${lng}`).join("|");
    if (fitKey !== lastFitKeyRef.current) {
      lastFitKeyRef.current = fitKey;
      if (boundsPoints.length === 1) {
        const only = boundsPoints[0]!;
        map.setView([only[0], only[1]], 14, { animate: false });
      } else if (boundsPoints.length > 1) {
        map.fitBounds(L.latLngBounds(boundsPoints), {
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
  }, [routes, boundsPoints, initialCenter, isAllDays, selectedItemId]);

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
