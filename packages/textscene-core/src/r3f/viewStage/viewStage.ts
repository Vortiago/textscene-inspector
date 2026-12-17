import { RUNNING_GAME_SHOW, type ViewQuality, type ViewShow } from '@textscene/utils/viewShow';
import { CANVAS_RENDERER_GL } from '../canvasRenderer/canvasRendererProps.js';
import { usePreviewFrameloop } from '../contexts/PreviewVisibilityContext.js';
import { deviceDpr, useDeviceDpr, useViewQuality } from '../viewShow/ViewShowContext.js';
import type { ViewportMode } from '../viewportMode.js';

// `alpha`: the 2D world draws over the stage behind it.
const GL_OVER_CHROME = { ...CANVAS_RENDERER_GL, alpha: true } as const;

/** The renderer options of `mode`'s canvas. */
export const stageGlOf = (mode: ViewportMode) => (mode === '2D' ? GL_OVER_CHROME : CANVAS_RENDERER_GL);

/** The game takes the device's ratio, as R3F's default does; the editor modes scale it by the quality. */
export const stageDprOf = (mode: ViewportMode, quality: ViewQuality, device = deviceDpr()): number =>
  mode === 'in-game' ? device : device * quality.renderScale;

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
 * What `mode`'s canvas follows of its view: the page's `<Canvas>` props, a worker root's settings.
 *
 * @canonical The canvas settings of a view mode
 */
export function useStageCanvas(mode: ViewportMode) {
  return {
    gl: stageGlOf(mode),
    dpr: stageDprOf(mode, useViewQuality(), useDeviceDpr()),
    frameloop: usePreviewFrameloop(),
  };
}
