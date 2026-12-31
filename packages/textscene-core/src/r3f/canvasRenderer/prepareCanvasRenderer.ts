import type { RootState } from '@react-three/fiber';
import { installTargetCopies } from '../../shaders/uniforms/textureCopies.js';
import { heldLiveTargetCopy } from '../liveTargets.js';
import { installCanvasSrgbMultiply } from '../canvasSrgbMultiply.js';
import { installGodotOpaqueOrder } from '../../shaders/pipeline/opaqueOrder.js';
import { installListRepeats } from '../../shaders/pipeline/repeats/listRepeats.js';
import { installGodotTransparentOrder } from '../../shaders/pipeline/transparentOrder.js';
import { drawRepeatsThroughSources } from '../../shaders/pipeline/repeats/repeatedDraw.js';
import { installDebugReplacementDraw } from '../../shaders/pipeline/debugReplacementDraw.js';
import { installGodotPolygonMode } from '../../shaders/pipeline/polygonMode.js';
import { installGodotRowFaces } from '../../shaders/pipeline/godotRows.js';
import { installDrawScopes } from '../../shaders/pipeline/drawScopes.js';
import { decideStoredDepthRead } from '../directionalShadow/storedDepthRead.js';

/** Decides the stored depth's read, which the program edits follow, then installs every renderer hook. */
export function prepareCanvasRenderer({ gl }: Pick<RootState, 'gl'>): void {
  decideStoredDepthRead(gl);
  installCanvasSrgbMultiply();
  installTargetCopies(heldLiveTargetCopy);
  installGodotOpaqueOrder(gl);
  installGodotTransparentOrder(gl);
  installListRepeats(gl);
  drawRepeatsThroughSources(gl);
  installGodotPolygonMode(gl);
  installDebugReplacementDraw(gl);
  installGodotRowFaces(gl);
  installDrawScopes(gl);
}
