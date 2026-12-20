/**
 * "Download PNG", "Copy image" and the "Light background" option for one chart (plan chunk
 * 4.2, §4.6).
 *
 * Rendered next to the `<Chart>` in a card's body, it contributes its items to the card's
 * single "⋯" menu while it is mounted: showing the "Table" view unmounts the chart and this
 * with it, so the menu never offers actions for a chart that is not there. The chart is
 * reached through its `ChartHandle`; no ECharts type crosses into the card.
 */
import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";

import type { ChartHandle } from "../charts/Chart";
import {
  EXPORT_PIXEL_RATIO,
  canvasToBlob,
  compositeChartImage,
  composeSubtitle,
} from "../charts/exportImage";
import { useMeta } from "../data/hooks";
import { filterChipTitle } from "../filters/filterLabels";
import { canCopyImage, copyImage } from "../lib/clipboard";
import { downloadBlob } from "../lib/download";
import { exportFilename } from "../lib/filename";
import { useViewState } from "../state/context";
import { useResolvedTheme } from "../theme";
import { CardExportContext } from "./Card";
import type { CardExportContribution } from "./cardMenu";
import type { ExportPath } from "./exportPath";
import "./export.css";

/** How long "Copied" / "Copy failed" stays visible. */
const STATUS_RESET_MS = 2000;

export interface ChartActionsProps {
  chartRef: RefObject<ChartHandle | null>;
  /** The card title, drawn as the image title. */
  title: string;
  /** The card's own subtitle (measure and range); active filters are appended. */
  subtitle: string;
  /** Tab, card and range the filename is built from. */
  target: ExportPath;
}

export function ChartActions({
  chartRef,
  title,
  subtitle,
  target,
}: ChartActionsProps): null {
  const { state } = useViewState();
  const accountNames = useMeta().data?.account_names;
  const theme = useResolvedTheme();
  const [light, setLight] = useState(false);
  const [status, setStatus] = useState<"copied" | "failed" | null>(null);
  const timer = useRef<number | null>(null);
  const cardMenu = useContext(CardExportContext);
  const actionsId = useId();

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const filters = useMemo(
    () => state.filters.map((clause) => filterChipTitle(clause, accountNames)).join("; "),
    [state.filters, accountNames],
  );
  const fullSubtitle = composeSubtitle([subtitle, filters]);

  const showStatus = (next: "copied" | "failed"): void => {
    setStatus(next);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setStatus(null);
      timer.current = null;
    }, STATUS_RESET_MS);
  };

  /** The composited PNG of the chart as it is now, or `null` if it cannot be made. */
  const render = async (): Promise<Blob | null> => {
    const rendered = chartRef.current?.getCanvas({
      pixelRatio: EXPORT_PIXEL_RATIO,
      lightBackground: light,
    });
    if (!rendered) return null;
    const family = getComputedStyle(document.documentElement).fontFamily || "system-ui, sans-serif";
    const canvas = compositeChartImage(
      rendered.canvas,
      { title, subtitle: fullSubtitle },
      rendered.colors,
      family,
    );
    return canvas ? canvasToBlob(canvas) : null;
  };

  const download = async (): Promise<void> => {
    const blob = await render();
    if (!blob) {
      showStatus("failed");
      return;
    }
    downloadBlob(
      blob,
      exportFilename({
        tab: target.tab,
        card: target.card,
        from: target.from,
        to: target.to,
        ext: "png",
      }),
    );
  };

  const copy = async (): Promise<void> => {
    const blob = await render();
    showStatus(blob && (await copyImage(blob)) ? "copied" : "failed");
  };

  const canCopy = canCopyImage();
  const contribution: CardExportContribution = {
    chart: {
      downloadPng: () => download(),
      ...(canCopy ? { copyImage: () => copy() } : {}),
      ...(theme === "dark"
        ? { lightBackground: { checked: light, onChange: (checked) => setLight(checked) } }
        : {}),
    },
    status: status === "copied" ? "Copied" : status === "failed" ? "Image failed" : "",
  };

  // Re-register on every render so the card's menu always closes over the current status,
  // light-background state and subtitle. A layout effect, so the controlled checkbox shows
  // its new state before the browser yields.
  useLayoutEffect(() => {
    if (!cardMenu) return undefined;
    return cardMenu(actionsId, contribution);
  });

  return null;
}
