import type { Rgba } from '../math/math.js';
import { unitByte } from './unitByte.js';

// servers/rendering/rendering_server.cpp:713
/** @canonical The stored bytes of a vertex colour. `vertexColorQuantize.md` lists the draws that pass it. */
export function quantizeVertexColor(color: Rgba): Rgba {
  return {
    r: unitByte(color.r),
    g: unitByte(color.g),
    b: unitByte(color.b),
    a: unitByte(color.a),
  };
}
