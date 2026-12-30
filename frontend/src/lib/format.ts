/**
 * Number formatting for the explorer (docs/CONVENTIONS.md §4.1).
 *
 * Every function takes an explicit locale (default "en-US") and currency, uses Intl.NumberFormat,
 * and renders a non-finite value as "—". Negative money uses the minus sign Intl renders for the
 * locale. Rounded output is for display only: CSV and clipboard text stay raw numbers.
 */

const EM_DASH = "—";
const MINUS = "\u2212";
const DEFAULT_LOCALE = "en-US";
const DEFAULT_CURRENCY = "USD";

/** Granularity of an axis period, as the API's aggregation parameter names it. */
export type PeriodGranularity = "day" | "week" | "month";

export type AxisMoneyOptions = {
  /** Tick interval in currency units; drives the decimals so adjacent ticks never collide. */
  interval?: number;
  currency?: string;
  locale?: string;
};

export type DeltaOptions = {
  currency?: string;
  locale?: string;
};

type MoneyFormatter = {
  format: (value: number) => string;
  symbol: string;
};

function safeLocale(locale: string): string {
  try {
    new Intl.NumberFormat(locale);
    return locale;
  } catch {
    return DEFAULT_LOCALE;
  }
}

/**
 * `build`, called once per locale and options. Building an `Intl` formatter takes far longer than
 * using it, and a table asks for the same few thousands of times. Only a handful of locale,
 * currency and digit combinations exist, so nothing is ever dropped.
 */
function reuse<Options extends object, Result>(
  build: (locale: string, options: Options) => Result,
): (locale: string, options: Options) => Result {
  const built = new Map<string, Result>();
  return (locale, options) => {
    const key = `${locale} ${JSON.stringify(options)}`;
    let result = built.get(key);
    if (result === undefined) {
      result = build(locale, options);
      built.set(key, result);
    }
    return result;
  };
}

const numberFormatter = reuse(
  (locale, options: Intl.NumberFormatOptions): ((value: number) => string) => {
    const formatter = new Intl.NumberFormat(safeLocale(locale), options);
    return (value) => formatter.format(value);
  },
);

const dateFormatter = reuse(
  (locale, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(safeLocale(locale), { timeZone: "UTC", ...options }),
);

/**
 * A currency formatter, or null when ICU does not know the code. ICU prints an unknown
 * three-letter code as the code itself ("ZZZ 1,234.50") and throws on a malformed one; both
 * cases fall back to a plain number, with the currency left to the column header.
 */
const currencyFormatter = reuse(
  (
    locale,
    { currency, ...options }: Intl.NumberFormatOptions & { currency: string },
  ): MoneyFormatter | null => {
    try {
      const formatter = new Intl.NumberFormat(safeLocale(locale), {
        style: "currency",
        currency,
        ...options,
      });
      const symbol =
        formatter.formatToParts(0).find((part) => part.type === "currency")?.value ?? "";
      if (symbol === "" || symbol.toUpperCase() === currency.toUpperCase()) return null;
      return { format: (value) => formatter.format(value), symbol };
    } catch {
      return null;
    }
  },
);

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function isTiny(value: number): boolean {
  return value !== 0 && Math.abs(value) < 0.005;
}

function tinyMoney(value: number, symbol: string): string {
  return `${value < 0 ? "-" : ""}<${symbol}0.01`;
}

/**
 * Sub-$1,000 smart money: cents for a partial dollar, none for a whole one. §4.1 shows
 * "$52" and "$987" beside "$3.40" in the smart/compact rows, so whole dollars drop the cents.
 */
function formatMoneySubThousand(value: number, currency: string, locale: string): string {
  const digits = Number.isInteger(value) ? 0 : 2;
  const options = { minimumFractionDigits: digits, maximumFractionDigits: digits };
  const money = currencyFormatter(locale, { currency, ...options });
  if (money) return isTiny(value) ? tinyMoney(value, money.symbol) : money.format(value);
  const plain = numberFormatter(locale, options);
  return isTiny(value) ? tinyMoney(value, "") : plain(value);
}

/** Always two decimals, grouped; a non-zero amount below a cent reads "<$0.01". */
export function formatMoneyExact(
  value: number,
  currency = DEFAULT_CURRENCY,
  locale = DEFAULT_LOCALE,
): string {
  if (!Number.isFinite(value)) return EM_DASH;
  const v = normalizeZero(value);
  const options = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  const money = currencyFormatter(locale, { currency, ...options });
  if (money) return isTiny(v) ? tinyMoney(v, money.symbol) : money.format(v);
  const plain = numberFormatter(locale, options);
  return isTiny(v) ? tinyMoney(v, "") : plain(v);
}

/** A "+" before a gain; a loss keeps the minus its formatter printed and zero has no sign. */
function withPlus(value: number, text: string): string {
  return Number.isFinite(value) && value > 0 ? `+${text}` : text;
}

/** `formatMoneyExact` for a change: "+$1,598.82", "-$12.00", "$0.00". */
export function formatMoneyExactSigned(
  value: number,
  currency = DEFAULT_CURRENCY,
  locale = DEFAULT_LOCALE,
): string {
  return withPlus(value, formatMoneyExact(value, currency, locale));
}

/** `formatMoneySmart` for a change: "+$38,551", "-$3.40", "$0". */
export function formatMoneySmartSigned(
  value: number,
  currency = DEFAULT_CURRENCY,
  locale = DEFAULT_LOCALE,
): string {
  return withPlus(value, formatMoneySmart(value, currency, locale));
}

/** `formatMoneyCompact` for a change: "+$38.6K", "-$340", "$0". */
export function formatMoneyCompactSigned(
  value: number,
  currency = DEFAULT_CURRENCY,
  locale = DEFAULT_LOCALE,
): string {
  return withPlus(value, formatMoneyCompact(value, currency, locale));
}

/** Tooltip and KPI-subtitle money: cents below $1,000, whole dollars to $1M, then 3 sig digits. */
export function formatMoneySmart(
  value: number,
  currency = DEFAULT_CURRENCY,
  locale = DEFAULT_LOCALE,
): string {
  if (!Number.isFinite(value)) return EM_DASH;
  const v = normalizeZero(value);
  const abs = Math.abs(v);
  if (abs < 1_000) return formatMoneySubThousand(v, currency, locale);
  if (abs < 1_000_000) {
    const options = { minimumFractionDigits: 0, maximumFractionDigits: 0 };
    const money = currencyFormatter(locale, { currency, ...options });
    return money ? money.format(v) : numberFormatter(locale, options)(v);
  }
  return compactMoney(v, currency, locale);
}

/** KPI tiles and data labels: as smart below $1,000, then Intl compact with 3 sig digits. */
export function formatMoneyCompact(
  value: number,
  currency = DEFAULT_CURRENCY,
  locale = DEFAULT_LOCALE,
): string {
  if (!Number.isFinite(value)) return EM_DASH;
  const v = normalizeZero(value);
  if (Math.abs(v) < 1_000) return formatMoneySubThousand(v, currency, locale);
  return compactMoney(v, currency, locale);
}

/** Always 3 significant digits, so "$3.10M" lines up with "$3.25M". */
function compactMoney(value: number, currency: string, locale: string): string {
  const options = {
    notation: "compact" as const,
    minimumSignificantDigits: 3,
    maximumSignificantDigits: 3,
  };
  const money = currencyFormatter(locale, { currency, ...options });
  return money ? money.format(value) : numberFormatter(locale, options)(value);
}

/**
 * One unit for the whole axis, chosen from maxAbs: none below 1K, K below 1M, M below 1B, then B.
 * Decimals come from the tick interval in that unit (0, then 1 below 1, then 2 below 0.1); below
 * $10 the axis uses 2 decimals and no unit. The zero tick carries no unit.
 */
export function makeAxisMoneyFormatter(
  maxAbs: number,
  options: AxisMoneyOptions = {},
): (value: number) => string {
  const { interval, currency = DEFAULT_CURRENCY, locale = DEFAULT_LOCALE } = options;
  const abs = Number.isFinite(maxAbs) ? Math.abs(maxAbs) : 0;

  let unit = "";
  let divisor = 1;
  if (abs >= 1_000_000_000) {
    unit = "B";
    divisor = 1_000_000_000;
  } else if (abs >= 1_000_000) {
    unit = "M";
    divisor = 1_000_000;
  } else if (abs >= 1_000) {
    unit = "K";
    divisor = 1_000;
  }

  let digits = 0;
  if (abs < 10) {
    digits = 2;
  } else if (typeof interval === "number" && Number.isFinite(interval) && interval > 0) {
    const inUnit = interval / divisor;
    digits = inUnit < 0.1 ? 2 : inUnit < 1 ? 1 : 0;
  }

  const bodyMoney = currencyFormatter(locale, {
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  const bodyText = bodyMoney
    ? bodyMoney.format
    : numberFormatter(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });

  const zeroDigits = abs < 10 ? 2 : 0;
  const zeroMoney = currencyFormatter(locale, {
    currency,
    minimumFractionDigits: zeroDigits,
    maximumFractionDigits: zeroDigits,
  });
  const zeroText = zeroMoney
    ? zeroMoney.format
    : numberFormatter(locale, {
        minimumFractionDigits: zeroDigits,
        maximumFractionDigits: zeroDigits,
      });

  return (value: number): string => {
    if (!Number.isFinite(value)) return EM_DASH;
    if (value === 0) return zeroText(0);
    return `${bodyText(value / divisor)}${unit}`;
  };
}

/** Percent from a fraction; below 0.1% but non-zero reads "<0.1%". */
export function formatPercent(p: number, locale = DEFAULT_LOCALE): string {
  if (!Number.isFinite(p)) return EM_DASH;
  const v = normalizeZero(p);
  const abs = Math.abs(v);
  if (abs < 0.001 && v !== 0) return "<0.1%";
  const digits = abs < 0.1 ? 1 : 0;
  return numberFormatter(locale, {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })(v);
}

/** "+5.3%" or "−5.3%" for a relative change; "new" when there was nothing to compare with. */
export function formatChangePercent(percent: number | null, locale = DEFAULT_LOCALE): string {
  if (percent === null || !Number.isFinite(percent)) return "new";
  const sign = percent > 0 ? "+" : percent < 0 ? MINUS : "";
  return `${sign}${formatPercent(Math.abs(percent), locale)}`;
}

/** "▲ $1,204 (+12%)": the glyph follows the value, the sign and true minus follow the percent. */
export function formatDelta(
  value: number,
  percent: number | null,
  options: DeltaOptions = {},
): string {
  const { currency = DEFAULT_CURRENCY, locale = DEFAULT_LOCALE } = options;
  if (!Number.isFinite(value)) return EM_DASH;
  const glyph = value >= 0 ? "▲" : "▼";
  const money = formatMoneySmart(Math.abs(value), currency, locale);
  return `${glyph} ${money} (${formatChangePercent(percent, locale)})`;
}

/**
 * Screen-reader text for a delta: the direction comes from the value (a rising cost is "up"),
 * and the percent magnitude is spelled out as a spoken number ("up 12 percent").
 */
export function formatDeltaSpoken(
  value: number,
  percent: number | null,
  locale = DEFAULT_LOCALE,
): string {
  if (!Number.isFinite(value)) return "unchanged";
  if (value === 0) return "unchanged";
  const direction = value > 0 ? "up" : "down";
  if (percent === null || !Number.isFinite(percent)) return `${direction}, new`;
  const magnitude = formatPercent(Math.abs(percent), locale);
  if (magnitude === "<0.1%") return `${direction} less than 0.1 percent`;
  // Drop the percent sign, locale spacing and a trailing ".0" that formatPercent adds to
  // small magnitudes ("3.0%" is spoken as "3 percent").
  const spoken = magnitude
    .replace(/%/g, "")
    .replace(/[\s\u00a0\u202f]+/g, "")
    .replace(/([.,])0+$/, "");
  return `${direction} ${spoken} percent`;
}

/** Grouped integer; compact with 3 significant digits from a million up. */
export function formatCount(value: number, locale = DEFAULT_LOCALE): string {
  if (!Number.isFinite(value)) return EM_DASH;
  const v = normalizeZero(value);
  if (Math.abs(v) >= 1_000_000) {
    return numberFormatter(locale, { notation: "compact", maximumSignificantDigits: 3 })(v);
  }
  return numberFormatter(locale, { maximumFractionDigits: 0 })(v);
}

function parseIsoUtc(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const date = match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    : new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Axis and tooltip titles, always in UTC; the year appears on day/week labels for multi-year ranges. */
export function formatPeriod(
  iso: string,
  granularity: PeriodGranularity,
  options: { locale?: string; spansMultipleYears?: boolean } = {},
): string {
  const { locale = DEFAULT_LOCALE, spansMultipleYears = false } = options;
  const date = parseIsoUtc(iso);
  if (!date) return EM_DASH;
  const format = (opts: Intl.DateTimeFormatOptions): string =>
    dateFormatter(locale, opts).format(date);
  if (granularity === "month") return format({ month: "short", year: "numeric" });
  const day = format(
    spansMultipleYears
      ? { month: "short", day: "numeric", year: "numeric" }
      : { month: "short", day: "numeric" },
  );
  return granularity === "week" ? `Wk of ${day}` : day;
}
