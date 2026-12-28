export const MASK_BITS = 32; // Each RGBA32UI channel holds one bit per row of one type.

/**
 * Area lights need a fifth channel.
 * @canonical Whether four cluster masks hold all scene elements
 * @perFrame
 */
export function fitsClusterMasks(
  omni: number,
  spot: number,
  area: number,
  decals: number,
  probes: number
): boolean {
  return area === 0 && omni <= MASK_BITS && spot <= MASK_BITS && decals <= MASK_BITS && probes <= MASK_BITS;
}
