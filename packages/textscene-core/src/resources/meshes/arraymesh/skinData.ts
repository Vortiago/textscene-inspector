import { bytesView } from '../../../utils/bytesView.js';
import type { SurfaceBones } from '../godotSurface.js';
import type { SkinLayout } from './surfaceFormat.js';

/** The eight slots of one 8-weight record, ranked before the trim. */
const SLOTS_8 = [0, 1, 2, 3, 4, 5, 6, 7] as const;

/** Bones for the surface, or undefined when there is nothing to read; `onShort` reports a short region. */
export function decodeSkin(
  skin: SkinLayout,
  skinData: Uint8Array,
  vertexCount: number,
  onShort: (actualBytes: number, expectedBytes: number) => void
): SurfaceBones | undefined {
  if (vertexCount === 0 || skinData.byteLength === 0) return undefined;
  const expectedBytes = skin.stride * vertexCount;
  if (skinData.byteLength < expectedBytes) {
    onShort(skinData.byteLength, expectedBytes);
    return undefined;
  }
  const view = bytesView(skinData);
  return skin.perVertex === 4
    ? storedSkin(view, skin.stride, vertexCount)
    : trimmedSkin(view, skin.stride, vertexCount);
}

/** As stored: each weight is its unorm16 value over 65535 (`rendering_server.cpp:1644-1678`). */
function storedSkin(view: DataView, stride: number, vertexCount: number): SurfaceBones {
  const indices = new Uint16Array(vertexCount * 4);
  const weights = new Float32Array(vertexCount * 4);
  for (let vertex = 0; vertex < vertexCount; vertex++) {
    const record = vertex * stride;
    for (let slot = 0; slot < 4; slot++) {
      indices[vertex * 4 + slot] = view.getUint16(record + slot * 2, true);
      weights[vertex * 4 + slot] = view.getUint16(record + 4 * 2 + slot * 2, true) / 65535;
    }
  }
  return { indices, weights };
}

/** Four largest weights and their paired indices, earlier slot winning a tie, renormalised by their total. */
function trimmedSkin(view: DataView, stride: number, vertexCount: number): SurfaceBones {
  const indices = new Uint16Array(vertexCount * 4);
  const weights = new Float32Array(vertexCount * 4);
  for (let vertex = 0; vertex < vertexCount; vertex++) {
    const record = vertex * stride;
    const weightOf = (slot: number) => view.getUint16(record + 8 * 2 + slot * 2, true);
    const kept = [...SLOTS_8].sort((a, b) => weightOf(b) - weightOf(a) || a - b).slice(0, 4);
    const total = kept.reduce<number>((sum, slot) => sum + weightOf(slot), 0);
    kept.forEach((slot, keptIndex) => {
      indices[vertex * 4 + keptIndex] = view.getUint16(record + slot * 2, true);
      weights[vertex * 4 + keptIndex] = total === 0 ? 0 : weightOf(slot) / total;
    });
  }
  return { indices, weights };
}
