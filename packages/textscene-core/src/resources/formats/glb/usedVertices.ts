/** Marks before a used vertex takes its input number, which is never negative. */
const UNUSED = -1;
const USED = -2;

/** The vertices a glTF primitive's triangles use, which Godot keeps (gltf_document.cpp:1496-1515). */
export interface UsedVertices {
  /** Each used vertex, ascending. */
  sources: Int32Array;
  /** The input vertex each geometry vertex becomes, or a negative mark for an unused one. */
  inputVertexOf: Int32Array;
}

/**
 * The vertices `indices` name, ascending, and the input vertex each geometry vertex becomes.
 * @canonical The vertices a glTF primitive keeps
 */
export function usedVertices(indices: ArrayLike<number>, vertexCount: number): UsedVertices {
  const inputVertexOf = new Int32Array(vertexCount).fill(UNUSED);
  for (let i = 0; i < indices.length; i++) inputVertexOf[indices[i]!] = USED;
  const sources: number[] = [];
  for (let vertex = 0; vertex < vertexCount; vertex++) {
    if (inputVertexOf[vertex] === USED) inputVertexOf[vertex] = sources.push(vertex) - 1;
  }
  return { sources: Int32Array.from(sources), inputVertexOf };
}
