export interface GpuFence {
  /** Poll without waiting for the GPU. */
  isDone(): boolean;
  /** Frees the marker, passed or not. A disposed fence reads as done. */
  dispose(): void;
}

/** One fence accounts for the staging memory of every band written in a single turn. */
export interface UploadPacer {
  /** How many bands of staging space this turn may use. */
  allowance(): number;
  /** The staging space used, rounded up to whole bands once per fence. */
  markIssued(bands: number): void;
}

/** No pacing: every frame may write as many bands as its time budget allows. */
export const UNPACED: UploadPacer = { allowance: () => Infinity, markIssued: () => {} };

/**
 * 6 MiB of 2 MiB bands on their way to the GPU at once. Under SwiftShader a write blocked
 * the main thread for 190 to 280 ms in about one 3D scene load in three with 8 MiB
 * outstanding, and in none of 20 with 6 MiB.
 */
const IN_FLIGHT_BANDS = 3;

/**
 * A starved GPU process can leave a fence unsignalled while frames keep ticking, and
 * the texture work never ends. Half a second is long enough that a healthy GPU has
 * drained the window first.
 */
const STALL_MS = 500;

interface IssuedGroup {
  fence: GpuFence;
  bands: number;
}

export class GpuPacer implements UploadPacer {
  /** Oldest first. Written by `markIssued`, trimmed by `allowance` as fences pass. */
  private readonly inFlight: IssuedGroup[] = [];

  /** When the window last drained or took a band, in `now` milliseconds. */
  private lastProgressAt = 0;

  constructor(
    private readonly fence: () => GpuFence,
    private readonly now: () => number = () => performance.now()
  ) {}

  allowance(): number {
    this.dropPassed();
    if (this.isStalled()) this.expireOldest();
    const onTheirWay = this.inFlight.reduce((sum, group) => sum + group.bands, 0);
    return Math.max(0, IN_FLIGHT_BANDS - onTheirWay);
  }

  markIssued(bands: number): void {
    this.inFlight.push({ fence: this.fence(), bands });
    this.lastProgressAt = this.now();
  }

  /** Frees every fence still on its way, as the canvas that issued them goes. */
  dispose(): void {
    this.release(this.inFlight.length);
  }

  private isStalled(): boolean {
    return this.inFlight.length > 0 && this.now() - this.lastProgressAt >= STALL_MS;
  }

  /** Give up on the oldest fence so a stuck GPU cannot block the queue indefinitely. */
  private expireOldest(): void {
    this.release(1);
    this.lastProgressAt = this.now();
  }

  /** The GPU runs commands in order, so a passed fence has passed every earlier group too. */
  private dropPassed(): void {
    for (let index = this.inFlight.length - 1; index >= 0; index--) {
      if (!this.inFlight[index]!.fence.isDone()) continue;
      this.release(index + 1);
      this.lastProgressAt = this.now();
      return;
    }
  }

  /** Release the oldest fences first, in submission order. */
  private release(count: number): void {
    for (const { fence } of this.inFlight.splice(0, count)) fence.dispose();
  }
}
