"use client";

import { useMemo } from "react";
import type { BarcodeFormat } from "@/db/schema";
import { generateBarcodeSvg } from "@/lib/barcode-svg";

interface BarcodeVectorProps {
  value: string;
  format: BarcodeFormat;
  title: string;
}

export function BarcodeVector({ value, format, title }: BarcodeVectorProps) {
  const model = useMemo(
    () => generateBarcodeSvg(value, format),
    [value, format],
  );

  if (!model) {
    return null;
  }

  if (model.format === "qr") {
    const quietZone = 4;
    const parts = model.viewBox.split(" ").map(Number);
    const totalSize = parts[2] || 33;
    return (
      <svg
        role="img"
        data-testid="ticket-qr-svg"
        data-barcode-format="qr"
        aria-label={`${title} 報到 QR 碼`}
        viewBox={model.viewBox}
        className="mx-auto h-48 w-48 sm:h-56 sm:w-56"
        shapeRendering="crispEdges"
      >
        <rect x={0} y={0} width={totalSize} height={totalSize} fill="#FFFFFF" />
        {model.rects.map((cell, idx) => (
          <rect
            key={`${cell.x}-${cell.y}-${idx}`}
            x={cell.x}
            y={cell.y}
            width={1}
            height={1}
            fill="#111111"
          />
        ))}
        <title>{`${title} QR Code (Quiet Zone ${quietZone})`}</title>
      </svg>
    );
  }

  return (
    <svg
      role="img"
      data-testid="ticket-barcode-svg"
      data-barcode-format={model.format}
      aria-label={`${title} ${model.format.toUpperCase()} 條碼`}
      viewBox={model.viewBox}
      className={
        model.format === "code128"
          ? "mx-auto h-32 w-full max-w-md"
          : model.format === "pdf417"
            ? "mx-auto h-36 w-full max-w-md"
            : "mx-auto h-48 w-48 sm:h-56 sm:w-56"
      }
      preserveAspectRatio="xMidYMid meet"
      shapeRendering="crispEdges"
    >
      <rect width="100%" height="100%" fill="#FFFFFF" />
      {model.paths.map((p, idx) => (
        <path
          key={idx}
          d={p.d}
          stroke={p.stroke}
          strokeWidth={p.strokeWidth ?? undefined}
          fill={p.fill}
        />
      ))}
    </svg>
  );
}
