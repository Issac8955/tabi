import QRCode from "qrcode";

export interface QrMatrix {
  size: number;
  cells: boolean[];
}

export function buildQrMatrix(rawValue: string): QrMatrix | null {
  const trimmed = rawValue.trim();
  if (!trimmed || trimmed.length > 1000) {
    return null;
  }

  try {
    const qr = QRCode.create(trimmed, { errorCorrectionLevel: "M" });
    const size = qr.modules.size;
    const data = qr.modules.data;
    const cells: boolean[] = new Array(size * size);

    for (let i = 0; i < size * size; i += 1) {
      cells[i] = Boolean(data[i]);
    }

    return { size, cells };
  } catch {
    return null;
  }
}

export function resolveTicketCheckinCode(params: {
  qrPayload?: string | null;
  bookingReference?: string | null;
}): string | null {
  const qr = params.qrPayload?.trim();
  if (qr) {
    return qr;
  }

  const ref = params.bookingReference?.trim();
  if (ref) {
    return ref;
  }

  return null;
}
