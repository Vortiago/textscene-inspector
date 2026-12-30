export const RUN_FRAMES = 120; // Two seconds at 60 frames a second.

/** Limit the wait for a background tab even when the opening frame took much longer. */
export const MAX_STALL_MS = 15_000;

/** A slow driver can return all the GPU queries together, seconds after the last frame. */
export const GPU_WAIT_MS = 10_000;
