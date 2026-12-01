/** The edges `[ax,ay, bx,by, …]` of `points`, back to the first when `closed`, or null under 2 points. */
export function occluderEdges(points: ArrayLike<number>, closed: boolean): Float32Array | null {
  const count = Math.floor(points.length / 2);
  if (count < 2) return null;
  const edgeCount = closed ? count : count - 1;
  const edges = new Float32Array(edgeCount * 4);
  for (let edge = 0; edge < edgeCount; edge++) {
    const next = (edge + 1) % count;
    edges.set([points[edge * 2]!, points[edge * 2 + 1]!, points[next * 2]!, points[next * 2 + 1]!], edge * 4);
  }
  return edges;
}
