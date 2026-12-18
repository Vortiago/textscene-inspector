/** A particle buffer a frame may rewrite in place: a draw writes `rows` again whenever `version` moves. */
export interface LiveRows {
  rows: Float32Array;
  version: number;
}
