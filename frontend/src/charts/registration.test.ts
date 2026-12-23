import { describe, expect, it } from "vitest";
import { TreemapChart } from "echarts/charts";
import {
  DataZoomInsideComponent,
  GridComponent,
  MarkAreaComponent,
  MarkLineComponent,
  MarkPointComponent,
} from "echarts/components";
import { LabelLayout } from "echarts/features";

import { ECHARTS_INSTALLERS } from "./Chart";

/**
 * ECharts is imported per module (`echarts/core` + explicit `use`), so an option that names a
 * component the bundle never registered is dropped in silence: no console warning, no error,
 * just a chart missing a layer. That is exactly how the Overview trend's selected-range shade
 * disappeared, because `markArea` is a component of its own and `MarkLineComponent` does not
 * pull it in (chunk 3.2). This asserts what `Chart` registers, so the next option builder that
 * reaches for a marker cannot ship a chart with the layer missing.
 */
describe("chart registration", () => {
  it("registers the marker components the option builders draw with", () => {
    expect(ECHARTS_INSTALLERS).toContain(MarkAreaComponent);
    expect(ECHARTS_INSTALLERS).toContain(MarkLineComponent);
    expect(ECHARTS_INSTALLERS).toContain(MarkPointComponent);
  });

  it("registers the grid every option builder lays its axes out on", () => {
    expect(ECHARTS_INSTALLERS).toContain(GridComponent);
  });

  it("registers label layout, which hides bar labels that would overlap", () => {
    expect(ECHARTS_INSTALLERS).toContain(LabelLayout);
  });

  it("registers inside dataZoom for the Explorer's long daily ranges", () => {
    // A daily range over 120 days turns inside zoom on (chunk 3.3). ECharts drops an
    // option whose component was never registered, so this keeps the zoom from vanishing.
    expect(ECHARTS_INSTALLERS).toContain(DataZoomInsideComponent);
  });

  it("registers the treemap the Breakdown tab draws", () => {
    // Chunk 5.1: without TreemapChart ECharts drops the series and the card stays blank.
    expect(ECHARTS_INSTALLERS).toContain(TreemapChart);
  });
});
