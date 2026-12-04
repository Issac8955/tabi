"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import L from "leaflet";
import { isValidCoordinates } from "@/lib/maps";

interface LeafletCoordinatePickerProps {
  lat: number | null;
  lng: number | null;
  defaultCenter: { lat: number; lng: number; zoom: number };
  onChange: (coords: { lat: number; lng: number }) => void;
}

function createPickerIcon(): L.DivIcon {
  return L.divIcon({
    className: "tabi-leaflet-marker",
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    html: '<div style="width:24px;height:24px;border-radius:6px;background:#C84B31;color:#FFFFFF;border:2px solid #FFFFFF;box-shadow:0 2px 6px rgba(24,23,21,0.3);display:flex;align-items:center;justify-content:center;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;font-weight:700;">●</div>',
  });
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function LeafletCoordinatePicker({
  lat,
  lng,
  defaultCenter,
  onChange,
}: LeafletCoordinatePickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChange);

  onChangeRef.current = onChange;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const hasInitialPin = isValidCoordinates(lat, lng);
    const centerLat = hasInitialPin ? lat! : defaultCenter.lat;
    const centerLng = hasInitialPin ? lng! : defaultCenter.lng;
    const zoom = hasInitialPin ? 15 : defaultCenter.zoom;

    const map = L.map(container, {
      center: [centerLat, centerLng],
      zoom,
      zoomControl: true,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
    }).addTo(map);

    map.on("click", (event: L.LeafletMouseEvent) => {
      onChangeRef.current({
        lat: round6(event.latlng.lat),
        lng: round6(event.latlng.lng),
      });
    });

    mapRef.current = map;

    const timerId = window.setTimeout(() => {
      map.invalidateSize();
    }, 150);

    return () => {
      window.clearTimeout(timerId);
      markerRef.current?.remove();
      markerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
    // Only initialize once when mounted inside the dialog
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) {
      return;
    }

    if (isValidCoordinates(lat, lng)) {
      const nextLatLng = L.latLng(lat!, lng!);
      if (markerRef.current) {
        markerRef.current.setLatLng(nextLatLng);
      } else {
        markerRef.current = L.marker(nextLatLng, {
          icon: createPickerIcon(),
        }).addTo(map);
      }
      map.panTo(nextLatLng, { animate: true });
    } else if (markerRef.current) {
      markerRef.current.remove();
      markerRef.current = null;
    }
  }, [lat, lng]);

  return (
    <div className="tabi-leaflet-root relative z-0 isolate h-[220px] w-full overflow-hidden rounded-md border border-border bg-card">
      <div
        ref={containerRef}
        className="h-full w-full"
        aria-label="點擊地圖設定行程座標"
      />
    </div>
  );
}
