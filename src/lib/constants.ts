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
