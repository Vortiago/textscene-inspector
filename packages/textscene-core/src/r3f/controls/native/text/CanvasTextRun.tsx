import { useMemo } from 'react';
import { rasterLayouts } from './rasterLayouts';
import { TextRunMesh, type TextRunProps } from './TextRunMesh';

/** A run on a canvas face: one mesh for each raster it needs. */
export default function CanvasTextRun(run: TextRunProps) {
  const { layout, strokeWidthPx = 0 } = run;
  const layouts = useMemo(() => rasterLayouts(layout, strokeWidthPx), [layout, strokeWidthPx]);
  return layouts.map((rasterLayout, i) => <TextRunMesh key={i} {...run} layout={rasterLayout} />);
}
