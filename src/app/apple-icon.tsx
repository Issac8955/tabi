import { ImageResponse } from "next/og";

export const size = {
  width: 180,
  height: 180,
};

export const contentType = "image/png";

export default function AppleIcon() {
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
          border: "4px solid #E2DDD3",
          overflow: "hidden",
          fontFamily: "monospace",
        }}
      >
        <div
          style={{
            width: "100%",
            height: "44px",
            backgroundColor: "#181715",
            color: "#FCFBF8",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: "16px",
            fontWeight: 700,
            letterSpacing: "0.16em",
          }}
        >
          TABI
        </div>

        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: "84px",
            fontWeight: 800,
            backgroundColor: "#FCFBF8",
            borderTop: "3px dashed #E2DDD3",
          }}
        >
          T
        </div>
      </div>
    ),
    {
      ...size,
    },
  );
}
