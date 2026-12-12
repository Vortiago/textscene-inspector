import { memoisedImport } from '../../resources/memoisedImport';

/** The canvas_item translator: the shader parser and three's TSL, which every 2D world draws through. */
export const loadCanvasShaderDraw = memoisedImport(() => import('./canvasShaderDraw'));

/** Starts the load ahead of the first item, as Godot builds its canvas shader at start-up. */
export function preloadCanvasShaderDraw(): void {
  loadCanvasShaderDraw().catch(() => {
    // The import logs its failure once, and each slot that needs the module reports it.
  });
}
