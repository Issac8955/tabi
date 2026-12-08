export const ITINERARY_CATEGORIES = [
  "flight",
  "lodging",
  "food",
  "attraction",
  "transit",
  "shopping",
  "other",
] as const;

export type ItineraryCategory = (typeof ITINERARY_CATEGORIES)[number];

export interface CategoryMeta {
  readonly label: string;
  readonly color: string;
  readonly cssVar: string;
}

export const CATEGORY_META: Record<ItineraryCategory, CategoryMeta> = {
  flight: {
    label: "航班",
    color: "#2B4C7E",
    cssVar: "var(--stamp-flight)",
  },
  lodging: {
    label: "住宿",
    color: "#2D6A4F",
    cssVar: "var(--stamp-lodging)",
  },
  food: {
    label: "餐飲",
    color: "#C84B31",
    cssVar: "var(--stamp-food)",
  },
  attraction: {
    label: "景點",
    color: "#C97B2A",
    cssVar: "var(--stamp-attraction)",
  },
  transit: {
    label: "交通",
    color: "#4A5D73",
    cssVar: "var(--stamp-transit)",
  },
  shopping: {
    label: "購物",
    color: "#7B4B6A",
    cssVar: "var(--stamp-shopping)",
  },
  other: {
    label: "其他",
    color: "#5C574F",
    cssVar: "var(--stamp-other)",
  },
};

export const DEFAULT_BASE_CURRENCY = "HKD";

export const COMMON_CURRENCIES = [
  { value: "HKD", label: "港幣 (HKD)" },
  { value: "TWD", label: "新台幣 (TWD)" },
  { value: "JPY", label: "日圓 (JPY)" },
  { value: "KRW", label: "韓元 (KRW)" },
  { value: "THB", label: "泰銖 (THB)" },
  { value: "SGD", label: "新加坡元 (SGD)" },
  { value: "USD", label: "美元 (USD)" },
  { value: "EUR", label: "歐元 (EUR)" },
  { value: "GBP", label: "英鎊 (GBP)" },
  { value: "AUD", label: "澳幣 (AUD)" },
  { value: "CAD", label: "加幣 (CAD)" },
  { value: "CNY", label: "人民幣 (CNY)" },
  { value: "MOP", label: "澳門元 (MOP)" },
] as const;

export const COMMON_TIMEZONES = [
  { value: "Asia/Tokyo", label: "東京 / 大阪 (Asia/Tokyo)" },
  { value: "Asia/Hong_Kong", label: "香港 (Asia/Hong_Kong)" },
  { value: "Asia/Taipei", label: "台北 (Asia/Taipei)" },
  { value: "Asia/Seoul", label: "首爾 (Asia/Seoul)" },
  { value: "Asia/Bangkok", label: "曼谷 (Asia/Bangkok)" },
  { value: "Asia/Singapore", label: "新加坡 (Asia/Singapore)" },
  { value: "Europe/London", label: "倫敦 (Europe/London)" },
  { value: "Europe/Paris", label: "巴黎 (Europe/Paris)" },
  { value: "America/New_York", label: "紐約 (America/New_York)" },
] as const;

export const TICKET_TYPES = [
  "flight",
  "train",
  "lodging",
  "attraction",
  "insurance",
  "other",
] as const;

export type TicketTypeValue = (typeof TICKET_TYPES)[number];

export const TICKET_VISIBILITIES = ["shared", "private"] as const;

export type TicketVisibilityValue = (typeof TICKET_VISIBILITIES)[number];

export interface TicketTypeMeta {
  readonly label: string;
  readonly color: string;
  readonly cssVar: string;
}

export const TICKET_TYPE_META: Record<TicketTypeValue, TicketTypeMeta> = {
  flight: { label: "機票", color: "#2B4C7E", cssVar: "var(--stamp-flight)" },
  train: {
    label: "鐵路／交通",
    color: "#4A5D73",
    cssVar: "var(--stamp-transit)",
  },
  lodging: {
    label: "住宿預訂",
    color: "#2D6A4F",
    cssVar: "var(--stamp-lodging)",
  },
  attraction: {
    label: "景點門票",
    color: "#C97B2A",
    cssVar: "var(--stamp-attraction)",
  },
  insurance: {
    label: "旅遊保險",
    color: "#7B4B6A",
    cssVar: "var(--stamp-shopping)",
  },
  other: { label: "其他憑證", color: "#5C574F", cssVar: "var(--stamp-other)" },
};

export const BOOKING_STATUSES = [
  "unbooked",
  "booked",
  "waitlist",
  "cancelled",
] as const;

export type BookingStatusValue = (typeof BOOKING_STATUSES)[number];

export interface BookingStatusMeta {
  readonly label: string;
  readonly cssVar: string;
}

export const BOOKING_STATUS_META: Record<BookingStatusValue, BookingStatusMeta> = {
  unbooked: { label: "未訂", cssVar: "var(--stamp-other)" },
  booked: { label: "已預約", cssVar: "var(--stamp-lodging)" },
  waitlist: { label: "候補", cssVar: "var(--stamp-attraction)" },
  cancelled: { label: "已取消", cssVar: "var(--stamp-food)" },
};

export const TRANSIT_MODES = [
  "rail",
  "bus",
  "flight",
  "car",
  "charter",
  "ferry",
  "walk",
  "other",
] as const;

export type TransitModeValue = (typeof TRANSIT_MODES)[number];

export const TRANSIT_MODE_META: Record<
  TransitModeValue,
  { readonly label: string }
> = {
  rail: { label: "鐵路" },
  bus: { label: "巴士" },
  flight: { label: "航班" },
  car: { label: "自駕" },
  charter: { label: "包車" },
  ferry: { label: "渡輪" },
  walk: { label: "步行" },
  other: { label: "其他" },
};

export const TRIP_PIN_CATEGORIES = [
  "hotel",
  "station",
  "convenience",
  "meeting",
  "other",
] as const;

export type TripPinCategoryValue = (typeof TRIP_PIN_CATEGORIES)[number];

export interface TripPinCategoryMeta {
  readonly label: string;
  readonly shortCode: string;
  readonly cssVar: string;
}

export const TRIP_PIN_CATEGORY_META: Record<
  TripPinCategoryValue,
  TripPinCategoryMeta
> = {
  hotel: { label: "酒店", shortCode: "宿", cssVar: "var(--stamp-lodging)" },
  station: { label: "車站", shortCode: "站", cssVar: "var(--stamp-transit)" },
  convenience: {
    label: "便利店",
    shortCode: "店",
    cssVar: "var(--stamp-attraction)",
  },
  meeting: { label: "集合點", shortCode: "集", cssVar: "var(--stamp-flight)" },
  other: { label: "參考地標", shortCode: "標", cssVar: "var(--stamp-other)" },
};

export const BARCODE_FORMATS = ["qr", "code128", "aztec", "pdf417"] as const;

export type BarcodeFormatValue = (typeof BARCODE_FORMATS)[number];

export const BARCODE_FORMAT_META: Record<
  BarcodeFormatValue,
  { readonly label: string }
> = {
  qr: { label: "QR Code" },
  code128: { label: "Code 128" },
  aztec: { label: "Aztec" },
  pdf417: { label: "PDF417" },
};

export const PACKING_SCOPES = ["personal", "shared"] as const;

export type PackingScopeValue = (typeof PACKING_SCOPES)[number];

export const PACKING_CATEGORIES = [
  "clothing",
  "electronics",
  "documents",
  "medicine",
  "toiletries",
  "gear",
  "general",
] as const;

export type PackingCategoryValue = (typeof PACKING_CATEGORIES)[number];

export interface PackingCategoryMeta {
  readonly label: string;
  readonly cssVar: string;
}

export const PACKING_CATEGORY_META: Record<
  PackingCategoryValue,
  PackingCategoryMeta
> = {
  clothing: { label: "衣物", cssVar: "var(--stamp-lodging)" },
  electronics: { label: "電器", cssVar: "var(--stamp-flight)" },
  documents: { label: "證件", cssVar: "var(--stamp-food)" },
  medicine: { label: "藥品", cssVar: "var(--stamp-shopping)" },
  toiletries: { label: "盥洗", cssVar: "var(--stamp-transit)" },
  gear: { label: "裝備", cssVar: "var(--stamp-attraction)" },
  general: { label: "一般", cssVar: "var(--stamp-other)" },
};
