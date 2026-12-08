// Pure: the images of the Chart section (the layer's flows).
import { asset } from "./frames.js";

/** The chart and the mark of the current step, for the mode. */
export function chartFrames(dark) {
  return {
    chart: asset("chart.svg", dark),
    mark: asset("chart-mark.svg", dark),
  };
}
