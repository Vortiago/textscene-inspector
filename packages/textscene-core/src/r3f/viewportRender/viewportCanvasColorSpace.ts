import {
  projectRenderingMethod,
  projectUsesHdr2D,
  type ProjectSettings,
} from '../../parser/projectSettingsParser.js';
import type { SubViewportProperties } from '../../nodes/viewport/subviewport/types.js';
import { canvasColorSpaceOf, SRGB_HALF_FLOAT_CANVAS, type CanvasColorSpace } from '../canvasColorSpace.js';
import { useProjectSettings } from '../contexts/ProjectSettingsContext.js';

/** The space of a viewport's canvas, over its 3D world too, as both write one target. */
export function viewportCanvasColorSpace(
  usesHdr2D: boolean,
  settings: ProjectSettings | null
): CanvasColorSpace {
  // rasterizer_gles3.cpp:392
  if (usesHdr2D && projectRenderingMethod(settings) === 'gl_compatibility') return SRGB_HALF_FLOAT_CANVAS;
  return canvasColorSpaceOf(usesHdr2D);
}

// scene_tree.cpp:2088
export function useRootCanvasColorSpace(): CanvasColorSpace {
  const { settings } = useProjectSettings();
  return viewportCanvasColorSpace(projectUsesHdr2D(settings), settings);
}

/** @canonical The colour space of a SubViewport's canvas */
export function useSubViewportCanvasColorSpace({
  use_hdr_2d: usesHdr2D,
}: Pick<SubViewportProperties, 'use_hdr_2d'>): CanvasColorSpace {
  return viewportCanvasColorSpace(usesHdr2D, useProjectSettings().settings);
}
