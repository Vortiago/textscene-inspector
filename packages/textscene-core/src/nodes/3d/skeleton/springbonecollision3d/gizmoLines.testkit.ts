import { FLOATS_PER_SEGMENT } from '../../../../godot/math/vector';

/** Each segment of flat segment ends as six numbers, to four decimals. */
export function segmentsOf(lines: Float32Array): number[][] {
  return Array.from({ length: lines.length / FLOATS_PER_SEGMENT }, (_, i) =>
    Array.from(
      lines.subarray(i * FLOATS_PER_SEGMENT, (i + 1) * FLOATS_PER_SEGMENT),
      (value) => Number(value.toFixed(4)) + 0
    )
  );
}
