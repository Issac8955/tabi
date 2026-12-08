import type { BarcodeFormat as TabiBarcodeFormat } from "@/db/schema";

export interface DecodedBarcodeResult {
  text: string;
  format: TabiBarcodeFormat;
}

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_CANVAS_DIMENSION = 1600;

function loadImageFromObjectUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("無法載入此圖片，請確認格式為 PNG／JPG／WEBP"));
    img.src = url;
  });
}

function mapZxingFormatToTabi(
  rawFormat: number,
  zxingEnum: {
    QR_CODE: number;
    CODE_128: number;
    AZTEC: number;
    PDF_417: number;
  },
): TabiBarcodeFormat {
  if (rawFormat === zxingEnum.CODE_128) return "code128";
  if (rawFormat === zxingEnum.AZTEC) return "aztec";
  if (rawFormat === zxingEnum.PDF_417) return "pdf417";
  return "qr";
}

/**
 * Pure client-side local barcode decoder (zero server upload).
 * Dynamically imports ZXing only when user triggers photo/screenshot scan.
 */
export async function decodeBarcodeFromImageFile(
  file: File,
): Promise<DecodedBarcodeResult | null> {
  if (!file.type.startsWith("image/")) {
    throw new Error("請選擇圖片或螢幕截圖檔案");
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error("圖片檔案不可超過 15 MB");
  }

  const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] =
    await Promise.all([import("@zxing/browser"), import("@zxing/library")]);

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageFromObjectUrl(objectUrl);
    const naturalWidth = img.naturalWidth || img.width;
    const naturalHeight = img.naturalHeight || img.height;
    if (naturalWidth <= 0 || naturalHeight <= 0) {
      return null;
    }

    const scale = Math.min(
      1,
      MAX_CANVAS_DIMENSION / Math.max(naturalWidth, naturalHeight),
    );
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("瀏覽器不支援 Canvas 圖片解析");
    }

    // Paint pure white background first so transparent PNG screenshots stay readable.
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const hints = new Map();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [
      BarcodeFormat.QR_CODE,
      BarcodeFormat.CODE_128,
      BarcodeFormat.AZTEC,
      BarcodeFormat.PDF_417,
    ]);
    hints.set(DecodeHintType.TRY_HARDER, true);

    const reader = new BrowserMultiFormatReader(hints);
    try {
      const result = reader.decodeFromCanvas(canvas);
      const text = result.getText().trim();
      if (!text) {
        return null;
      }
      return {
        text,
        format: mapZxingFormatToTabi(result.getBarcodeFormat(), BarcodeFormat),
      };
    } catch {
      return null;
    }
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
