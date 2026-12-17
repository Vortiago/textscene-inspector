import { RUNNING_GAME_SHOW, type ViewQuality, type ViewShow } from '@textscene/utils/viewShow';
import { CANVAS_RENDERER_GL } from '../canvasRenderer/canvasRendererProps.js';
import { usePreviewFrameloop } from '../contexts/PreviewVisibilityContext.js';
import { deviceDpr, previewDprOf, useViewQuality } from '../viewShow/ViewShowContext.js';
import type { ViewportMode } from '../viewportMode.js';

// `alpha`: the 2D world draws over the stage behind it.
const GL_OVER_CHROME = { ...CANVAS_RENDERER_GL, alpha: true } as const;

/** The renderer options of `mode`'s canvas. */
export const stageGlOf = (mode: ViewportMode) => (mode === '2D' ? GL_OVER_CHROME : CANVAS_RENDERER_GL);

// R3F's default, a range: R3F reads the window's ratio again after a zoom or a move to another display.
const WINDOW_DPR: [number, number] = [1, 2];

/** A worker root's ratio. A worker has no window for R3F to read, so the game's is the page's, clamped. */
export const stageDprOf = (mode: ViewportMode, quality: ViewQuality): number =>
  mode === 'in-game' ? deviceDpr() : previewDprOf(quality);

const pageDprOf = (mode: ViewportMode, quality: ViewQuality): number | [number, number] =>
  mode === 'in-game' ? WINDOW_DPR : previewDprOf(quality);

/**
 * The In-game mode takes no pointer, and the 2D mode picks no node yet.
 *
 * @canonical Whether a view mode picks nodes
 */
export const picksNodes = (mode: ViewportMode): boolean => mode === '3D';

/**
 * The running game draws no editor helper, whatever the host shows.
 *
 * @canonical The show a view mode draws
 */
export const stageShowOf = (mode: ViewportMode, show: Partial<ViewShow> | undefined) =>
  mode === 'in-game' ? { ...show, ...RUNNING_GAME_SHOW } : show;

/**
 * What the page's `<Canvas>` of `mode` follows of its view.
 *
 * @canonical The canvas settings of a view mode
 */
export function useStageCanvas(mode: ViewportMode) {
  return { gl: stageGlOf(mode), dpr: pageDprOf(mode, useViewQuality()), frameloop: usePreviewFrameloop() };
}
