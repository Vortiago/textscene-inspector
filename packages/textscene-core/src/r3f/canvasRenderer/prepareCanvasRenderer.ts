import type { RootState } from '@react-three/fiber';
import { installTargetCopies } from '../../shaders/uniforms/textureCopies.js';
import { heldLiveTargetCopy } from '../liveTargets.js';
import { installCanvasSrgbMultiply } from '../canvasSrgbMultiply.js';
import { installGodotOpaqueOrder } from '../../shaders/pipeline/opaqueOrder.js';
import { installGodotPolygonMode } from '../../shaders/pipeline/polygonMode.js';
import { installGodotRowFaces } from '../../shaders/pipeline/godotRows.js';
import { installDrawnRange } from '../../shaders/pipeline/drawnRange.js';
import { decideStoredDepthRead } from '../directionalShadow/storedDepthRead.js';

/** Decides the stored depth's read, which the program edits follow, then installs every renderer hook. */
export function prepareCanvasRenderer({ gl }: Pick<RootState, 'gl'>): void {
  decideStoredDepthRead(gl);
  installCanvasSrgbMultiply();
  installTargetCopies(heldLiveTargetCopy);
  installGodotOpaqueOrder(gl);
  installGodotPolygonMode(gl);
  installGodotRowFaces(gl);
  installDrawnRange(gl);
}
