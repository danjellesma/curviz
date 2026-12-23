/**
 * The calendar heatmap (plan chunk 5.3, §4.3): daily cost as week columns by weekday rows.
 *
 * Pure, like the other option builders. `buildCalendarModel` lays the days of a span out on
 * the grid (Monday first); days outside the data are simply not cells, so they stay empty.
 * `buildCalendarOption` draws it on two category axes with a continuous `visualMap` whose
 * ramp is the `--seq-*` steps, low to high, and whose end labels are formatted money.
 */
import { formatMoneyCompact, formatMoneySmart, formatPeriod } from "../lib/format";
import {
  addDays,
  compareIsoDates,
  formatIsoDate,
  parseIsoDate,
  type IsoDate,
} from "../lib/dates";
import type { Palette } from "./palette";
import { escapeHtml } from "./tooltip";

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Safety bound on a model: a year plus the partial weeks at both ends. */
const MAX_DAYS = 371;

/**
 * Week columns the grid always has room for, as many as most months span: a single
 * day or week keeps the cell width of a month instead of stretching across the card.
 */
const MIN_WEEKS = 5;

export interface CalendarCell {
  /** `YYYY-MM-DD`. */
  date: string;
  /** Index into `weeks`. */
  week: number;
  /** 0 = Monday. */
  weekday: number;
  value: number;
}

export interface CalendarModel {
  /** The Monday of every week column, as `YYYY-MM-DD`. */
  weeks: string[];
  cells: CalendarCell[];
  min: number;
  max: number;
  /** First and last day drawn. */
  from: string;
  to: string;
}

/** 0 = Monday ... 6 = Sunday. */
export function weekdayIndex(date: IsoDate): number {
  const day = new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
  return (day + 6) % 7;
}

/**
 * The grid for `from`..`to`: one cell per day, a value of 0 for a day without a cost row.
 * `null` for an empty or invalid span.
 */
export function buildCalendarModel(
  span: { from: string; to: string },
  costs: ReadonlyMap<string, number>,
): CalendarModel | null {
  const start = parseIsoDate(span.from);
  const end = parseIsoDate(span.to);
  if (!start || !end || compareIsoDates(start, end) > 0) return null;

  const weeks: string[] = [];
  const cells: CalendarCell[] = [];
  let min = Infinity;
  let max = -Infinity;

  let day = start;
  for (let count = 0; count < MAX_DAYS && compareIsoDates(day, end) <= 0; count += 1) {
    const weekday = weekdayIndex(day);
    const monday = formatIsoDate(addDays(day, -weekday));
    if (weeks.length === 0 || weeks[weeks.length - 1] !== monday) weeks.push(monday);
    const date = formatIsoDate(day);
    const value = costs.get(date) ?? 0;
    cells.push({ date, week: weeks.length - 1, weekday, value });
    min = Math.min(min, value);
    max = Math.max(max, value);
    day = addDays(day, 1);
  }
  if (cells.length === 0) return null;
  return {
    weeks,
    cells,
    min,
    max,
    from: cells[0].date,
    to: cells[cells.length - 1].date,
  };
}

/**
 * One label per week column: the month of the week that holds the 1st of a month (with the
 * year on January and on the first label when the span crosses years), the first column
 * labelled with its own month when the next label is at least 3 weeks away, and "" elsewhere.
 */
export function monthLabels(model: CalendarModel): string[] {
  const labels = model.weeks.map(() => "");
  const multiYear = model.from.slice(0, 4) !== model.to.slice(0, 4);
  const text = (month: number, year: number, withYear: boolean): string =>
    withYear && multiYear ? `${MONTHS[month - 1]} ${year}` : MONTHS[month - 1];

  for (const cell of model.cells) {
    const date = parseIsoDate(cell.date);
    if (!date || date.day !== 1) continue;
    labels[cell.week] = text(date.month, date.year, date.month === 1);
  }

  const firstLabeled = labels.findIndex((label) => label !== "");
  if (firstLabeled < 0 || firstLabeled >= 3) {
    const first = parseIsoDate(model.from);
    if (first) labels[0] = text(first.month, first.year, true);
  }
  return labels;
}

export interface CalendarOptionInput {
  model: CalendarModel;
  colors: Palette;
  /** The `--seq-*` steps, low to high. */
  ramp: string[];
  currency?: string;
  /** Row label in the tooltip, e.g. "Net amortized cost". */
  measure: string;
}

interface CalendarParam {
  data?: { date?: string };
  value?: unknown;
}

/** Date and money for one hovered cell; the date is escaped, the money is formatted. */
export function calendarTooltipHtml(
  params: unknown,
  currency: string | undefined,
  measure: string,
): string {
  const param = (Array.isArray(params) ? params[0] : params) as CalendarParam | undefined;
  const date = param?.data?.date;
  if (!param || !date) return "";
  const value = Array.isArray(param.value) ? Number(param.value[2]) : Number(param.value);
  return (
    `<div class="curviz-tooltip-title">${escapeHtml(formatPeriod(date, "day", { spansMultipleYears: true }))}</div>` +
    `<div class="curviz-tooltip-row">` +
    `<span class="curviz-tooltip-value">${escapeHtml(formatMoneySmart(value, currency))}</span>` +
    `<span class="curviz-tooltip-name">${escapeHtml(measure)}</span>` +
    `</div>`
  );
}

/** `weeks` followed by the Mondays that fill the grid up to `MIN_WEEKS` columns. */
function gridWeeks(weeks: readonly string[]): string[] {
  const grid = [...weeks];
  const first = parseIsoDate(weeks[0]);
  while (first && grid.length < MIN_WEEKS) {
    grid.push(formatIsoDate(addDays(first, grid.length * 7)));
  }
  return grid;
}

/**
 * The ends of the color ramp. A flat span (a single day, say) has no range of its own, so it
 * is measured against zero; one that is all zero still needs a width.
 */
function rampBounds(model: CalendarModel): { min: number; max: number } {
  if (model.max > model.min) return { min: model.min, max: model.max };
  const min = Math.min(model.min, 0);
  const max = Math.max(model.max, 0);
  return { min, max: max > min ? max : min + 1 };
}

/** The week-by-weekday heatmap. Height is the `chart-h-heatmap` class (18 px per row + 64). */
export function buildCalendarOption(input: CalendarOptionInput): object {
  const { model, colors, ramp, currency } = input;
  const labels = monthLabels(model);
  const { min, max } = rampBounds(model);

  return {
    animation: false,
    grid: { left: 8, right: 16, top: 24, bottom: 40, containLabel: true },
    tooltip: {
      trigger: "item",
      formatter: (params: unknown) => calendarTooltipHtml(params, currency, input.measure),
    },
    xAxis: {
      type: "category",
      position: "top",
      data: gridWeeks(model.weeks),
      axisTick: { show: false },
      axisLine: { show: false },
      splitLine: { show: false },
      axisLabel: {
        interval: 0,
        hideOverlap: true,
        rotate: 0,
        color: colors.muted,
        fontSize: 11,
        formatter: (_value: string, index: number) => labels[index] ?? "",
      },
    },
    yAxis: {
      type: "category",
      inverse: true,
      data: [...WEEKDAYS],
      axisTick: { show: false },
      axisLine: { show: false },
      splitLine: { show: false },
      axisLabel: { interval: 0, color: colors.muted, fontSize: 11 },
    },
    visualMap: {
      type: "continuous",
      min,
      max,
      calculable: false,
      orient: "horizontal",
      left: "center",
      bottom: 0,
      itemWidth: 12,
      itemHeight: 140,
      textStyle: { color: colors.text, fontSize: 11 },
      // The end labels are set as text: a continuous map draws no bound labels of its own
      // unless it is calculable (draggable), and here it is a legend only.
      text: [formatMoneyCompact(max, currency), formatMoneyCompact(min, currency)],
      formatter: (value: number) => formatMoneyCompact(Number(value), currency),
      inRange: { color: [...ramp] },
    },
    series: [
      {
        name: input.measure,
        type: "heatmap",
        data: model.cells.map((cell) => ({
          value: [cell.week, cell.weekday, cell.value],
          date: cell.date,
        })),
        itemStyle: { borderColor: colors.surface, borderWidth: 2, borderRadius: 2 },
        emphasis: { itemStyle: { borderColor: colors.text, borderWidth: 1 } },
      },
    ],
  };
}
