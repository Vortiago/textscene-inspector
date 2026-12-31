/**
 * Times a frame's GPU work per render step with `EXT_disjoint_timer_query_webgl2`. WebGL runs one
 * `TIME_ELAPSED` query at a time, so a nested step ends its parent's query and starts its own: each
 * query times one segment of one step's own work, and the frame's segments sum to its GPU time.
 */

const TIMER_EXTENSION = 'EXT_disjoint_timer_query_webgl2';

interface TimerQueryExtension {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

// A burst submits several frames before the browser can deliver any of their results.
const MAX_PENDING_TICKS = 10;

// Even one draw per tick can outpace the driver. Limit both measured frames and per-draw queries.
const MAX_CAPTURE_FRAMES = 256;
const MAX_CAPTURE_QUERIES = 16_384;

/** Segment keys and queries share an index. Each frame keeps its submission number until collection. */
class GpuFrame<K> {
  number = 0;
  tick = 0;
  captured = false;
  isWhole = true;
  readonly keys: K[] = [];
  readonly queries: WebGLQuery[] = [];
}

/** Times segments named by a `K` each, such as a render step. */
export class GpuTimer<K> {
  private running = false;
  private tick = 0;
  private pendingQueries = 0;
  private frame = new GpuFrame<K>();
  /** Closed frames whose results have not all arrived, oldest first. */
  private readonly pending: GpuFrame<K>[] = [];
  private readonly spare: GpuFrame<K>[] = [];
  private readonly pool: WebGLQuery[] = [];

  /** Null when the context offers no timer query. */
  static create<K>(gl: WebGL2RenderingContext): GpuTimer<K> | null {
    const ext = gl.getExtension(TIMER_EXTENSION) as TimerQueryExtension | null;
    return ext ? new GpuTimer<K>(gl, ext) : null;
  }

  private constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly ext: TimerQueryExtension
  ) {}

  /** Ends the running segment and starts one for `key`. A lost context times nothing. */
  switchTo(key: K): void {
    this.endSegment();
    // A lost context's `createQuery` returns null, which `beginQuery` refuses with a TypeError.
    if (this.gl.isContextLost()) return;
    const query = this.pool.pop() ?? this.gl.createQuery();
    if (!query) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, query);
    this.running = true;
    this.frame.keys.push(key);
    this.frame.queries.push(query);
  }

  /** Exclude the gap before the next segment from the queries. The frame has no total GPU time. */
  pause(): void {
    this.endSegment();
    this.frame.isWhole = false;
  }

  endFrame(number: number, displayTick = true, captured = false): void {
    this.endSegment();
    if (displayTick) this.tick++;
    if (this.frame.queries.length) {
      this.frame.number = number;
      this.frame.tick = this.tick;
      this.frame.captured = captured;
      this.pendingQueries += this.frame.queries.length;
      this.pending.push(this.frame);
      this.frame = this.spare.pop() ?? new GpuFrame<K>();
    } else this.frame.isWhole = true;
    while (this.pending.length) {
      const oldest = this.pending[0]!;
      if (oldest.captured) {
        if (this.pending.length <= MAX_CAPTURE_FRAMES && this.pendingQueries <= MAX_CAPTURE_QUERIES) break;
      } else if (oldest.tick > this.tick - MAX_PENDING_TICKS) break;
      this.discard(this.takeOldest());
    }
  }

  private takeOldest(): GpuFrame<K> {
    const frame = this.pending.shift()!;
    this.pendingQueries -= frame.queries.length;
    return frame;
  }

  /** Later frames can be in flight while a recording waits for its final samples. */
  pendingSince(firstFrame: number, lastFrame = Infinity): number {
    let count = 0;
    for (let i = this.pending.length - 1; i >= 0 && this.pending[i]!.number >= firstFrame; i--) {
      if (this.pending[i]!.number <= lastFrame) count++;
    }
    return count;
  }

  /** Delivers all segments and frames in order. Counts only frames with no gaps between segments. */
  collect(
    onSegment: (key: K, ns: number, frame: number, isWhole: boolean) => void,
    onFrame: (frame: number) => void
  ): number {
    // A lost context voids every query it made, so the pool empties and a restored context gets new ones.
    if (this.gl.isContextLost()) {
      this.pending.length = 0;
      this.pendingQueries = 0;
      this.pool.length = 0;
      return 0;
    }
    // A disjoint operation, such as a clock change, voids every result in flight.
    if (this.gl.getParameter(this.ext.GPU_DISJOINT_EXT)) {
      for (const frame of this.pending) this.recycle(frame);
      this.pending.length = 0;
      this.pendingQueries = 0;
      return 0;
    }
    let frames = 0;
    while (this.pending.length > 0 && this.hasArrived(this.pending[0]!)) {
      const frame = this.takeOldest();
      for (let i = 0; i < frame.queries.length; i++) {
        const ns = this.gl.getQueryParameter(frame.queries[i]!, this.gl.QUERY_RESULT) as number;
        onSegment(frame.keys[i]!, ns, frame.number, frame.isWhole);
      }
      onFrame(frame.number);
      if (frame.isWhole) frames += 1;
      this.recycle(frame);
    }
    return frames;
  }

  dispose(): void {
    this.endSegment();
    this.discard(this.frame);
    for (const frame of this.pending) this.discard(frame);
    this.pending.length = 0;
    this.pendingQueries = 0;
    this.spare.length = 0;
    // eslint-disable-next-line no-restricted-syntax -- collect drops a lost context's queries undeleted
    for (const query of this.pool.splice(0)) this.gl.deleteQuery(query);
  }

  private endSegment(): void {
    if (!this.running) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.running = false;
  }

  /** Queries resolve in order, so a frame whose last query has resolved has resolved whole. */
  private hasArrived(frame: GpuFrame<K>): boolean {
    return this.gl.getQueryParameter(frame.queries.at(-1)!, this.gl.QUERY_RESULT_AVAILABLE) as boolean;
  }

  private recycle(frame: GpuFrame<K>): void {
    for (const query of frame.queries) this.pool.push(query);
    this.release(frame);
  }

  private discard(frame: GpuFrame<K>): void {
    // eslint-disable-next-line no-restricted-syntax -- collect drops a lost context's queries undeleted
    for (const query of frame.queries) this.gl.deleteQuery(query);
    this.release(frame);
  }

  private release(frame: GpuFrame<K>): void {
    frame.isWhole = true;
    frame.keys.length = 0;
    frame.queries.length = 0;
    this.spare.push(frame);
  }
}
