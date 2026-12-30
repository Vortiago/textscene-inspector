interface PrimitiveVertices {
  positions: Float32Array;
  /** RGB for each position. */
  colors?: Float32Array;
}

function hasFiniteFloats(positions: Float32Array, start: number, end: number): boolean {
  for (let i = start; i < end; i++) if (!Number.isFinite(positions[i])) return false;
  return true;
}

/**
 * Godot draws no pixel of a primitive with an `inf` or `nan` vertex, and three.js cannot bound one.
 *
 * @canonical Line or triangle vertices without the primitives that a non-finite vertex spoils
 */
export function finitePrimitives(
  { positions, colors }: PrimitiveVertices,
  floatsPerPrimitive: number
): PrimitiveVertices {
  if (positions.every(Number.isFinite)) return { positions, colors };
  const keptStarts: number[] = [];
  for (let start = 0; start + floatsPerPrimitive <= positions.length; start += floatsPerPrimitive) {
    if (hasFiniteFloats(positions, start, start + floatsPerPrimitive)) keptStarts.push(start);
  }
  const onlyKept = (array: Float32Array) => {
    const kept = new Float32Array(keptStarts.length * floatsPerPrimitive);
    keptStarts.forEach((start, index) =>
      kept.set(array.subarray(start, start + floatsPerPrimitive), index * floatsPerPrimitive)
    );
    return kept;
  };
  return { positions: onlyKept(positions), colors: colors && onlyKept(colors) };
}
