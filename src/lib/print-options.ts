export interface PrintSheetOptions {
  showTimeline: boolean;
  showSpanBanners: boolean;
  showEmergency: boolean;
  showSharedTickets: boolean;
  showPlanB: boolean;
  showSharedPacking: boolean;
  showGroupSettlement: boolean;
  /**
   * Privacy guard (Decision 8.2): MUST ALWAYS default to `false`.
   */
  showPrivateTickets: boolean;
  /**
   * Privacy guard (Decision 8.2): MUST ALWAYS default to `false`.
   */
  showPersonalExpenses: boolean;
}

export const DEFAULT_PRINT_SHEET_OPTIONS: PrintSheetOptions = {
  showTimeline: true,
  showSpanBanners: true,
  showEmergency: true,
  showSharedTickets: true,
  showPlanB: false,
  showSharedPacking: false,
  showGroupSettlement: false,
  showPrivateTickets: false,
  showPersonalExpenses: false,
};

const QUERY_PARAM_KEYS: Record<keyof PrintSheetOptions, string> = {
  showTimeline: "timeline",
  showSpanBanners: "spans",
  showEmergency: "emergency",
  showSharedTickets: "sharedTickets",
  showPlanB: "planB",
  showSharedPacking: "packing",
  showGroupSettlement: "settlement",
  showPrivateTickets: "privateTickets",
  showPersonalExpenses: "personalExpenses",
};

function parseBoolParam(
  raw: string | string[] | undefined,
  fallback: boolean,
): boolean {
  const val = Array.isArray(raw) ? raw[0] : raw;
  if (val === "1" || val === "true") {
    return true;
  }
  if (val === "0" || val === "false") {
    return false;
  }
  return fallback;
}

export function parsePrintOptionsFromSearchParams(
  searchParams: Record<string, string | string[] | undefined>,
): PrintSheetOptions {
  return {
    showTimeline: parseBoolParam(
      searchParams[QUERY_PARAM_KEYS.showTimeline],
      DEFAULT_PRINT_SHEET_OPTIONS.showTimeline,
    ),
    showSpanBanners: parseBoolParam(
      searchParams[QUERY_PARAM_KEYS.showSpanBanners],
      DEFAULT_PRINT_SHEET_OPTIONS.showSpanBanners,
    ),
    showEmergency: parseBoolParam(
      searchParams[QUERY_PARAM_KEYS.showEmergency],
      DEFAULT_PRINT_SHEET_OPTIONS.showEmergency,
    ),
    showSharedTickets: parseBoolParam(
      searchParams[QUERY_PARAM_KEYS.showSharedTickets],
      DEFAULT_PRINT_SHEET_OPTIONS.showSharedTickets,
    ),
    showPlanB: parseBoolParam(
      searchParams[QUERY_PARAM_KEYS.showPlanB],
      DEFAULT_PRINT_SHEET_OPTIONS.showPlanB,
    ),
    showSharedPacking: parseBoolParam(
      searchParams[QUERY_PARAM_KEYS.showSharedPacking],
      DEFAULT_PRINT_SHEET_OPTIONS.showSharedPacking,
    ),
    showGroupSettlement: parseBoolParam(
      searchParams[QUERY_PARAM_KEYS.showGroupSettlement],
      DEFAULT_PRINT_SHEET_OPTIONS.showGroupSettlement,
    ),
    showPrivateTickets: parseBoolParam(
      searchParams[QUERY_PARAM_KEYS.showPrivateTickets],
      DEFAULT_PRINT_SHEET_OPTIONS.showPrivateTickets,
    ),
    showPersonalExpenses: parseBoolParam(
      searchParams[QUERY_PARAM_KEYS.showPersonalExpenses],
      DEFAULT_PRINT_SHEET_OPTIONS.showPersonalExpenses,
    ),
  };
}

export function serializePrintOptionsToQuery(
  options: PrintSheetOptions,
): string {
  const params = new URLSearchParams();
  (Object.keys(QUERY_PARAM_KEYS) as Array<keyof PrintSheetOptions>).forEach(
    (key) => {
      if (options[key] !== DEFAULT_PRINT_SHEET_OPTIONS[key]) {
        params.set(QUERY_PARAM_KEYS[key], options[key] ? "1" : "0");
      }
    },
  );
  return params.toString();
}
