# curviz conventions

The specifications every change follows. The section numbers are the ones code comments cite.
How to contribute a change is in [CONTRIBUTING.md](../CONTRIBUTING.md).

## 4. Cross-cutting specifications

These are decisions, not suggestions. Code comments cite them by number (§4.3).

### 4.1 Number formatting (`frontend/src/lib/format.ts`)

All functions take an explicit `locale` (default `"en-US"`) and `currency`, and use
`Intl.NumberFormat`. Negative money uses the minus sign Intl renders for the locale (`-` in
`en-US`), in charts, tooltips and tables alike; only the percent in `formatDelta` uses `−`.
Examples are for `en-US`, `USD`.

| Function | Where used | Rule | Examples |
|---|---|---|---|
| `formatMoneyExact(v)` | Tables, CSV-preview, `title` attributes | Always 2 decimals, grouped. If `0 < |v| < 0.005`, show `<$0.01` (or `-<$0.01` for negatives) | `$1,234,567.89`, `$0.42`, `<$0.01`, `$0.00` |
| `formatMoneySmart(v)` | Tooltips, KPI subtitles | `|v| < 1,000`: 2 decimals. `1,000 ≤ |v| < 1,000,000`: 0 decimals, grouped. `|v| ≥ 1,000,000`: compact, exactly 3 significant digits | `$999.99`, `$12,345`, `$1.23M`, `$45.6B` |
| `formatMoneyCompact(v)` | KPI tiles, data labels on bars, treemap labels | `|v| < 1,000`: as `formatMoneySmart`. Else Intl `notation: "compact"` with exactly 3 significant digits | `$12.3K`, `$1.23M`, `$3.10M`, `$987` |
| `makeAxisMoneyFormatter(maxAbs)` | Value axes | Choose **one** unit for the whole axis from `maxAbs`: `< 1K` none, `< 1M` K, `< 1B` M, else B. Choose decimals from the tick interval so adjacent ticks never print the same text (0 decimals unless the interval in that unit is < 1, then 1, then 2). If `maxAbs < 10`, use 2 decimals and no unit | ticks `$0 $50K $100K $150K`; `$0 $0.5M $1.0M $1.5M`; `$0.00 $2.50 $5.00` |
| `formatPercent(p)` | Shares, deltas | `p` is a fraction. `|p| < 0.001` and `p ≠ 0`: `<0.1%`. `< 0.1`: 1 decimal. Else 0 decimals | `<0.1%`, `4.2%`, `37%` |
| `formatDelta(v, p)` | KPI and mover rows | Signed money (`formatMoneySmart`) and signed percent, with `▲`/`▼` glyph. `p` is `relativeChange` (`lib/change.ts`): the change over the size of the base, so both have the same sign, and `null` when the base is 0: show `new` | `▲ $1,204 (+12%)`, `▼ $3.40 (−0.8%)`, `▲ $52 (new)` |
| `formatMoneyExactSigned(v)`, `formatMoneySmartSigned(v)`, `formatMoneyCompactSigned(v)` | Changes: tables (column kind `change`), tooltips, bar labels | As the unsigned function, with `+` before an increase; zero has no sign. Exports stay raw | `+$1,598.82`, `+$38,551`, `-$340`, `$0.00` |
| `formatCount(v)` | Line items, files, resource counts | Grouped integer; compact with 3 significant digits at ≥ 1M | `34,650`, `12.4M` |
| `formatPeriod(iso, granularity)` | Axis labels and tooltip titles, **always in UTC** | day: `Oct 3`; week: `Wk of Oct 3`; month: `Oct 2026`; add the year to day/week labels only when the range spans more than one year | `Oct 3`, `Wk of Sep 28`, `Oct 2026` |

Rules: a value that has been rounded always has its exact value one hover or one table away.
CSV and clipboard text exports are never rounded (raw numbers, `.` decimal separator, no
grouping, no currency symbol; the currency goes in the column header).

### 4.2 Color (`frontend/src/theme.css`, `frontend/src/charts/palette.ts`)

An eight-slot categorical palette that passes the validator in both modes. Re-run the validator
after any change, and adjust a slot rather than reorder:

| Slot | Light | Dark |
|---|---|---|
| 1 blue | `#257de0` | `#338ced` |
| 2 orange | `#f47230` | `#e76624` |
| 3 aqua | `#00b894` | `#00a888` |
| 4 yellow | `#f2a600` | `#d28e05` |
| 5 magenta | `#ee7fac` | `#e24d8b` |
| 6 green | `#008a17` | `#0aac23` |
| 7 violet | `#6a4ce2` | `#9887ef` |
| 8 red | `#ec4647` | `#eb6263` |
| Other | `#8a8f98` | `#96a1ae` |

Validate with the dataviz skill's `scripts/validate_palette.js "<hex,...>" --mode light` and
`--mode dark` (the dark surface is today's `--surface`, `#141b28`). A FAIL blocks the change.

Assignment rules:

- **Color follows the entity, never its rank in the current view.** The server ranks series over
  the whole dataset for the chosen measure (`rank_over: "dataset"`); slot *n* goes to
  the *n*th entity in that ranking. A filter that removes entities must not repaint the rest.
  A tab with a fixed scope (Compute) ranks inside it with `rank_filters`, which never holds the
  user's own filters.
- At most 8 named series per chart; the rest fold into **Other** (gray, always last in the stack
  and legend).
- In the treemap, a named value without a slot wears one of eight outlined neutrals
  (`neutralShades`), chosen by its place in the dataset ranking. Only Other wears Other's gray.
- **Sequential** (heatmap, treemap depth): one hue, slot-1 blue ramp, light → dark. **Diverging**
  (movers, deltas): cost up = red-orange `#f18a59`, cost down = blue `#257de0`, neutral gray at 0.
  Rising cost is "bad" in this product.
- **Status** colors (good, warning, serious, critical) are reserved for warnings, always paired with an icon and a word.
- Text never wears a series color. Labels, values and legend text use `--text` / `--muted`.

- **Navy header:** the header row, filter row and Overview hero are navy in both themes. Text,
  controls and chart marks on them use the `--nav-*` variables, never `--text`, `--surface` or a
  series color. Popovers opened from there keep the surface colors.

- **Font:** Geist, one variable woff2 in `frontend/src/fonts/` (Latin only, system fonts for the
  rest), served by curviz itself. `main.tsx` waits for it before the first render because charts
  draw their text once. Numbers in columns need `font-variant-numeric: tabular-nums`: Geist's
  default digits have different widths.

### 4.3 Chart rules (`frontend/src/charts/`)

| Rule | Value |
|---|---|
| Forms | Time series: stacked bar (default) or line/area. Overview trend: one total bar per month, selected months highlighted, services in the tooltip and table. Ranked categories: ranked list (10 px bar on a `--track` track, value and optional change columns on the right, the full row clickable). Composition: treemap. Calendar: heatmap. Change: diverging horizontal bar. **No pie or donut. No dual y-axes.** |
| Heights | Time series 320 px (240 px below 600 px wide). Horizontal bar: 28 px per row + 48 px, max 12 rows, remainder in the table. Ranked list: 38 px per row, max 12. Treemap 420 px. Heatmap: 18 px per row + 64 px. Set by the option builder, applied as a CSS class, never as inline style |
| Width | Fill the card; cards sit in a CSS grid of at most two columns (`repeat(auto-fit, minmax(max(420px, calc(50% - 8px)), 1fr))`), full-width for time series. The page is at most 1600 px wide |
| Marks | Bar max width 32 px; time series widen it for few periods, evenly from 32 px at 12 to 96 px at 3 or fewer (`seriesBarMaxWidth`); 2 px gap between stacked segments (`itemStyle.borderColor = surface, borderWidth: 1` on each side), 4 px radius on the top of the top segment only. Lines 2 px, symbols hidden except on hover; show symbols when a series has fewer than 3 points |
| Axes | Value axis via `makeAxisMoneyFormatter`. Category axis `hideOverlap: true`, no rotation; let ECharts skip labels. Gridlines hairline `--line`. Baseline at 0 always included (`scale: false`). Movers: each side of zero fits its own data on one 1-2-5 tick grid (`divergingAxis`) |
| Legend | Shown for ≥ 2 series, `type: "scroll"`, top, text `--text`. Not shown for one series |
| Labels | No number on every segment. Overview trend: the total over each month, selected months in `--text` weight 600 and the rest muted, colliding labels hidden. Stacked time-series bars: the total above each bar for up to 14 bars, without the series switched off in the legend. Horizontal bars: one compact value label at the end of each bar. Treemap: name + compact value when the tile fits |
| Empty | Fewer than one data point: an `EmptyState` with the reason, not an empty axis |
| Treemap Other | On the Breakdown tab the top-level Other opens to the next 8 values plus a further Other. The breadcrumb gains an "Other" step; the URL path never does. Chart, table and CSV show the same rows. Not interactive in reports |
| Calendar | At least 5 week columns; when all values are equal the color scale starts from 0 |
| Layers | Charts are isolated; table headers 1, filter bar 20, popovers 30, dialogs above |
| Animation | Off |

### 4.4 Tooltip rules (`frontend/src/charts/tooltip.ts`)

The tooltip is built as an HTML string with classes only (CSP), every name passed through
`escapeHtml`. ECharts options set by the chart wrapper for every chart:

```ts
tooltip: {
  confine: true,            // never leave the chart box
  transitionDuration: 0,
  enterable: false,          // no appendTo: the tooltip stays inside the chart container
  className: "curviz-tooltip",
  position: tooltipPosition, // see below
}
```

- **Position:** place the box 16 px right of and 16 px above the pointer; flip to the left when it
  would cross the right edge, and below when it would cross the top. Never
  place the box over the hovered bar: keep 8 px from it, sideways for columns and above or below
  for horizontal bars. The empty part of a wide band may be covered. With no room on either
  side, use the edge of the roomier side. Pure functions `hoveredMark` and `tooltipPosition`,
  with unit tests.
- **Content:** title (period or category) → rows sorted by value, largest first → for stacked
  charts a **Total** row with a hairline above it. Each row: a 12 × 2 px line key in the series
  color (a `<span class="curviz-key curviz-key-N">`, colors from CSS classes `curviz-key-1` …
  `-8` and `-other`, since inline color is not allowed), the value first in bold
  (`formatMoneySmart`), then the name in `--muted`, then the share of total (`formatPercent`) for
  stacked or grouped charts. Change values are
  signed and their key uses `curviz-key-up` or `curviz-key-down`.
- **Length:** at most 10 rows. More series → the top 9, then `+N more · $X`. Rows with value 0 are
  omitted. Names longer than 40 characters are cut with `…` (full name in the table).
- **Size:** `max-width: 320px`, `font-size: 12px`, the same surface and border as cards. Hide the
  tooltip on scroll, on tab change and on `mouseleave`.
- **Trigger:** `axis` with a shadow pointer for time series; `item` for horizontal bars, treemap
  and heatmap.
- **Keyboard:** charts are not focus traps. Every card with a chart has a "Table" toggle that shows
  the same numbers as a table, so no value depends on hover.

### 4.5 Data fetching

- `@tanstack/react-query` with one `QueryClient`, `staleTime: Infinity` (the data never changes
  during a run), `placeholderData: keepPreviousData` so cards hold their last render while
  refetching, `retry: false` (errors are local and deterministic).
- Query keys are `["query", spec]` where `spec` is the normalized `QuerySpec` (sorted filter values,
  defaults left out), so equal views share a cache entry.
- A card asks for its own numbers (`useCostQuery`, `useSpecQuery`) from the view state and spreads
  `cardState(...)` into its card; tabs and report blocks only lay cards out.

### 4.6 Export rules

| Export | How | Filename |
|---|---|---|
| CSV (table or chart data) | Build text in memory, `Blob` → `URL.createObjectURL` → `<a download>` click → revoke | `curviz-<tab>-<card>-<from>_<to>.csv` |
| PNG (one chart) | A chart drawn on the navy header or flush with its card passes an `exportOption` in surface colors with a margin. `chart.renderToCanvas({ pixelRatio: 2, backgroundColor: surface })` (not the deprecated `getRenderedCanvas`), composite onto a new canvas with a 56 px header band drawn with canvas 2D (card title, then a subtitle line: measure, date range, active filters), then `canvas.toBlob` | `curviz-<tab>-<card>-<from>_<to>.png` |
| Copy image | Same canvas → `navigator.clipboard.write([new ClipboardItem({"image/png": blob})])`; show a short "Copied" status; hide the button when `ClipboardItem` is missing | |
| Copy table | TSV to `navigator.clipboard.writeText`, pastes into spreadsheets | |
| Print / PDF | `window.print()` with a print stylesheet; charts are resized to page width before printing and the light palette is forced | |

CSV format: UTF-8 with BOM (so Excel opens it correctly), comma separator, RFC 4180 quoting, one
header row, raw numbers. Header names include the currency, e.g. `cost_usd`. A leading `=`, `+`,
`-` or `@` in a text cell is prefixed with `'` (CSV injection).
