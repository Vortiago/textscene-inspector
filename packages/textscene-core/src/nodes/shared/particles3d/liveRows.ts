/** A particle buffer a frame may rewrite in place: a draw writes `rows` again whenever `version` moves. */
export interface LiveRows {
  rows: Float32Array;
  version: number;
}

/** Before the draws that read the rows: three uploads a geometry before `onBeforeRender`, a frame late. */
export const POSE_WRITE_PRIORITY = -2;

/** The frame priority of a geometry that copies the rows, before what derives from that geometry. */
export const ROWS_COPY_PRIORITY = -1;
