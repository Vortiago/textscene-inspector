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

/**
 * A driver resolves a query two or three frames on. A frame still unresolved after this many has
 * lost its results, so its queries are deleted, never reused.
 */
const MAX_PENDING_FRAMES = 10;

/** Segment keys and queries share an index. Each frame keeps its submission number until collection. */
class GpuFrame<K> {
  number = 0;
  readonly keys: K[] = [];
  readonly queries: WebGLQuery[] = [];
}

/** Times segments named by a `K` each, such as a render step. */
export class GpuTimer<K> {
  private running = false;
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

  endFrame(number: number): void {
    this.endSegment();
    if (this.frame.queries.length === 0) return;
    this.frame.number = number;
    this.pending.push(this.frame);
    if (this.pending.length > MAX_PENDING_FRAMES) this.discard(this.pending.shift()!);
    this.frame = this.spare.pop() ?? new GpuFrame<K>();
  }

  /** Hands each arrived frame's segments to `onSegment`, oldest first, then `onFrame`. Answers the count. */
  collect(onSegment: (key: K, ns: number, frame: number) => void, onFrame: (frame: number) => void): number {
    // A lost context voids every query it made, so the pool empties and a restored context gets new ones.
    if (this.gl.isContextLost()) {
      this.pending.length = 0;
      this.pool.length = 0;
      return 0;
    }
    // A disjoint operation, such as a clock change, voids every result in flight.
    if (this.gl.getParameter(this.ext.GPU_DISJOINT_EXT)) {
      for (const frame of this.pending) this.recycle(frame);
      this.pending.length = 0;
      return 0;
    }
    let frames = 0;
    while (this.pending.length > 0 && this.hasArrived(this.pending[0]!)) {
      const frame = this.pending.shift()!;
      for (let i = 0; i < frame.queries.length; i++) {
        const ns = this.gl.getQueryParameter(frame.queries[i]!, this.gl.QUERY_RESULT) as number;
        onSegment(frame.keys[i]!, ns, frame.number);
      }
      onFrame(frame.number);
      this.recycle(frame);
      frames += 1;
    }
    return frames;
  }

  dispose(): void {
    this.endSegment();
    this.discard(this.frame);
    for (const frame of this.pending) this.discard(frame);
    this.pending.length = 0;
    this.spare.length = 0;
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
    for (const query of frame.queries) this.gl.deleteQuery(query);
    this.release(frame);
  }

  private release(frame: GpuFrame<K>): void {
    frame.keys.length = 0;
    frame.queries.length = 0;
    this.spare.push(frame);
  }
}
