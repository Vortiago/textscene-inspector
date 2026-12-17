import type { ComputeDraw } from '../../template/compute/emitComputePass.js';
import { bindingsBySlot } from '../bindingSlots.js';
import type { ComputeProgram } from '../computeProgram.js';
import type { ComputeDispatch } from '../dispatchTypes.js';

/** A pass reads and draws every image format as four 32-bit floats. */
export const STAGED_TEXEL_BYTES = 16;

/** The float textures and targets that dispatches keep on the GPU at once. */
export const STAGED_BYTES_AT_MOST = 2 ** 28;

/** The bytes a dispatch's images take as float textures, and as targets where the passes store them. */
export function stagedBytes(
  draws: readonly ComputeDraw[],
  program: ComputeProgram,
  dispatch: ComputeDispatch
) {
  const stored = new Set(draws.flatMap(({ target }) => (target.kind === 'image' ? [target.name] : [])));
  const given = bindingsBySlot(program.slots, dispatch);
  let bytes = 0;
  for (const resource of program.resources) {
    const image = given[resource.slot]?.image;
    if (!image) continue;
    const copies = stored.has(resource.name) ? 2 : 1;
    bytes += image.width * image.height * STAGED_TEXEL_BYTES * copies;
  }
  return bytes;
}

/** Why a dispatch with its tables does not fit the staging budget, which leaves the tile memory free. */
export function stagingReason(
  draws: readonly ComputeDraw[],
  program: ComputeProgram,
  dispatch: ComputeDispatch,
  tableBytes: number
): string | undefined {
  const bytes = stagedBytes(draws, program, dispatch);
  if (bytes + tableBytes <= STAGED_BYTES_AT_MOST) return undefined;
  const tables = tableBytes > 0 ? `, and its tables ${tableBytes}` : '';
  return `its images take ${bytes} bytes as float textures and targets${tables}, past ${STAGED_BYTES_AT_MOST}`;
}
