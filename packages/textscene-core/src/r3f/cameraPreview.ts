import type { Camera } from '@react-three/fiber';

/** The part of the editor's controls the preview state reads, as this layer imports no editor view. */
interface PreviewingControls {
  isPreviewing(rendered: Camera): boolean;
}

const hasPreview = (controls: unknown): controls is PreviewingControls =>
  typeof (controls as Partial<PreviewingControls> | null)?.isPreviewing === 'function';

/** @canonical Whether a canvas draws through a previewed Camera3D instead of its editor camera */
export function isDrawingPreview({ camera, controls }: { camera: Camera; controls: unknown }): boolean {
  return hasPreview(controls) && controls.isPreviewing(camera);
}
