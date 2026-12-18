/** A particle buffer a frame may rewrite in place: a draw writes `rows` again whenever `version` moves. */
export interface LiveRows {
  rows: Float32Array;
  version: number;
}

/** `rows` as a buffer nothing rewrites: a new buffer is a new `LiveRows`. */
export function heldRows(rows: Float32Array): LiveRows {
  return { rows, version: 0 };
}
