import bwipjs from "bwip-js/browser";
import type { BarcodeFormat } from "@/db/schema";
import { buildQrMatrix } from "@/lib/qr-matrix";

export interface BarcodeSvgPath {
  d: string;
  stroke: string;
  strokeWidth: string | null;
  fill: string;
}

export interface BarcodeSvgModel {
  format: BarcodeFormat;
  viewBox: string;
  rects: Array<{ x: number; y: number }>;
  paths: BarcodeSvgPath[];
  svgMarkup: string;
}

const BWIP_BCID_BY_FORMAT: Record<Exclude<BarcodeFormat, "qr">, string> = {
  code128: "code128",
  aztec: "azteccode",
  pdf417: "pdf417",
};

function parseSvgAttr(tag: string, attrName: string): string | null {
  const regex = new RegExp(`${attrName}="([^"]*)"`, "i");
  const match = regex.exec(tag);
  return match?.[1] ?? null;
}

export function generateBarcodeSvg(
  rawValue: string,
  format: BarcodeFormat = "qr",
): BarcodeSvgModel | null {
  const trimmed = rawValue.trim();
  if (!trimmed || trimmed.length > 1000) {
    return null;
  }

  if (format === "qr") {
    const matrix = buildQrMatrix(trimmed);
    if (!matrix) {
      return null;
    }

    const quietZone = 4;
    const totalSize = matrix.size + quietZone * 2;
    const rects: Array<{ x: number; y: number }> = [];
    for (let row = 0; row < matrix.size; row += 1) {
      for (let col = 0; col < matrix.size; col += 1) {
        if (matrix.cells[row * matrix.size + col]) {
          rects.push({ x: col + quietZone, y: row + quietZone });
        }
      }
    }

    const viewBox = `0 0 ${totalSize} ${totalSize}`;
    const rectSvg = rects
      .map(
        (r) =>
          `<rect x="${r.x}" y="${r.y}" width="1" height="1" fill="#111111" />`,
      )
      .join("");
    const svgMarkup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" shape-rendering="crispEdges"><rect width="${totalSize}" height="${totalSize}" fill="#FFFFFF" />${rectSvg}</svg>`;

    return {
      format: "qr",
      viewBox,
      rects,
      paths: [],
      svgMarkup,
    };
  }

  try {
    const bcid = BWIP_BCID_BY_FORMAT[format];
    const svgMarkup = bwipjs.toSVG({
      bcid,
      text: trimmed,
      includetext: false,
      paddingwidth: 8,
      paddingheight: 8,
      barcolor: "111111",
      backgroundcolor: "FFFFFF",
      scale: format === "code128" ? 3 : 4,
      ...(format === "code128" ? { height: 18 } : {}),
    });

    const viewBoxMatch = /viewBox="([^"]+)"/i.exec(svgMarkup);
    const viewBox = viewBoxMatch?.[1] ?? "0 0 240 80";

    const paths: BarcodeSvgPath[] = [];
    const pathTagRegex = /<path\b([^>]*)\/?>(?:<\/path>)?/gi;
    let match: RegExpExecArray | null;
    while ((match = pathTagRegex.exec(svgMarkup)) !== null) {
      const attrs = match[1] ?? "";
      const d = parseSvgAttr(attrs, "d");
      if (!d) continue;
      const rawStroke = parseSvgAttr(attrs, "stroke");
      const rawFill = parseSvgAttr(attrs, "fill");
      const strokeWidth = parseSvgAttr(attrs, "stroke-width");

      // Skip explicit white background rects/paths if emitted by bwip-js
      if (
        rawFill?.toLowerCase() === "#ffffff" ||
        rawStroke?.toLowerCase() === "#ffffff"
      ) {
        continue;
      }

      const stroke = rawStroke && rawStroke !== "none" ? "#111111" : "none";
      const fill =
        rawFill && rawFill !== "none"
          ? "#111111"
          : !rawStroke
            ? "#111111"
            : "none";

      paths.push({
        d,
        stroke,
        strokeWidth,
        fill,
      });
    }

    if (paths.length === 0) {
      return null;
    }

    return {
      format,
      viewBox,
      rects: [],
      paths,
      svgMarkup,
    };
  } catch {
    return null;
  }
}
