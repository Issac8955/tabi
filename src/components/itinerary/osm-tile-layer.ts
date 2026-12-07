"use client";

import L from "leaflet";
import { OSM_TILE_REFERRER_POLICY, OSM_TILE_URL } from "@/lib/route-map";

const TabiOsmTileLayer = L.TileLayer.extend({
  createTile(
    this: L.TileLayer & { getTileUrl(coords: L.Coords): string },
    coords: L.Coords,
    done: L.DoneCallback,
  ): HTMLElement {
    const tile = document.createElement("img");

    L.DomEvent.on(
      tile,
      "load",
      L.Util.bind(
        (this as unknown as { _tileOnLoad: (d: L.DoneCallback, t: HTMLImageElement) => void })._tileOnLoad,
        this,
        done,
        tile,
      ),
    );
    L.DomEvent.on(
      tile,
      "error",
      L.Util.bind(
        (this as unknown as { _tileOnError: (d: L.DoneCallback, t: HTMLImageElement, e: Event) => void })._tileOnError,
        this,
        done,
        tile,
      ),
    );

    // Explicitly assign referrerPolicy before src so OSM always receives pure origin Referer,
    // and never set crossOrigin which breaks OSM tile loading under strict CORS.
    tile.referrerPolicy = OSM_TILE_REFERRER_POLICY;
    tile.alt = "";
    tile.src = this.getTileUrl(coords);

    return tile;
  },
});

export function createOsmTileLayer(options?: {
  compactAttribution?: boolean;
}): L.TileLayer {
  const attribution = options?.compactAttribution
    ? '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>'
    : '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

  const LayerCtor = TabiOsmTileLayer as unknown as new (
    urlTemplate: string,
    options?: L.TileLayerOptions,
  ) => L.TileLayer;

  return new LayerCtor(OSM_TILE_URL, {
    maxZoom: 19,
    referrerPolicy: OSM_TILE_REFERRER_POLICY,
    attribution,
  });
}
