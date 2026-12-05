import { ImageResponse } from "next/og";

export function generateImageMetadata() {
  return [
    {
      id: "32",
      alt: "Tabi",
      size: { width: 32, height: 32 },
      contentType: "image/png",
    },
    {
      id: "192",
      alt: "Tabi",
      size: { width: 192, height: 192 },
      contentType: "image/png",
    },
    {
      id: "512",
      alt: "Tabi",
      size: { width: 512, height: 512 },
      contentType: "image/png",
    },
  ];
}

export default async function Icon({
  id,
}: {
  id: Promise<string> | string;
}) {
  const resolvedId = await Promise.resolve(id);
  const pixelSize =
    resolvedId === "512" ? 512 : resolvedId === "192" ? 192 : 32;
  const isCompact = pixelSize <= 32;
  const borderWidth = Math.max(1, Math.round(pixelSize / 32));
  const radius = Math.round(pixelSize * 0.14);
  const headerHeight = Math.round(pixelSize * 0.24);
  const titleFontSize = Math.round(pixelSize * (isCompact ? 0.52 : 0.44));
  const tagFontSize = Math.max(9, Math.round(pixelSize * 0.085));

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          backgroundColor: "#F7F5F0",
          color: "#181715",
          border: `${borderWidth}px solid #E2DDD3`,
          borderRadius: `${radius}px`,
          overflow: "hidden",
          fontFamily: "monospace",
        }}
      >
        <div
          style={{
            width: "100%",
            height: `${headerHeight}px`,
            backgroundColor: "#181715",
            color: "#FCFBF8",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: `${tagFontSize}px`,
            fontWeight: 700,
            letterSpacing: "0.14em",
          }}
        >
          {isCompact ? "" : "TABI"}
        </div>

        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: `${titleFontSize}px`,
            fontWeight: 800,
            letterSpacing: "-0.04em",
            backgroundColor: "#FCFBF8",
            borderTop: `${borderWidth}px dashed #E2DDD3`,
          }}
        >
          T
        </div>
      </div>
    ),
    {
      width: pixelSize,
      height: pixelSize,
    },
  );
}
