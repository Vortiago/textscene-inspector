import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { markTexels, texelBinding, texelBuffer, texelOrigin } from '../../resources/textures/texelOrigin.js';
import type { TracedJobName } from '../../workers/importSteps.js';
import { JobTrace, type JobClock, type JobDelivery, type JobRecord } from '../../workers/jobTrace.js';
import { summarizeJobs } from './jobSummary.js';
import { JobUploads } from './jobUploads.js';
import { pageJobPolicy, type JobPolicy } from '../../workers/jobPolicy.js';
import { pageEnvironment } from '../../utils/pageEnvironment.js';

const LIMIT = 512;
const EVENT_LIMIT = 4096;
let nextJob = 1;
let nextView = 1;

interface JobEvent {
  job: number;
  delivery: number;
  view: number;
  revision: number;
  atMs: number;
  bytes: number;
  cpuMs: number;
}

export interface JobReport {
  version: 1;
  policy: JobPolicy;
  timeOrigin: number;
  startMs: number;
  endMs: number;
  revision: number;
  overflow: number;
  summary: ReturnType<typeof summarizeJobs>;
  jobs: JobRecord[];
  uploads?: JobEvent[];
}

function jobClock(): JobClock {
  const timeOrigin = pageEnvironment().timeOrigin;
  if (timeOrigin === undefined) return performance;
  const offset = performance.timeOrigin - timeOrigin;
  return { timeOrigin, now: () => offset + performance.now() };
}

function createTrace(
  kind: TracedJobName,
  input: unknown,
  source?: THREE.Texture,
  clock: JobClock = jobClock()
): JobTrace {
  const trace = new JobTrace(nextJob++, kind, input, clock);
  // A readback can reverse the rows into a new buffer. Capture the original before dispatch.
  const buffer = source && texelBuffer(source);
  if (buffer) trace.inputOrigin = texelOrigin(buffer);
  return trace;
}

export class JobRecorder {
  readonly trace = createTrace;
  // Two recordings and a shared build may start on the same clock tick.
  private readonly firstJob = nextJob;
  private readonly traces = new Map<JobTrace, JobDelivery[]>();
  private readonly events: JobEvent[] = [];
  private readonly sources = new WeakMap<object, JobTrace>();
  private readonly startMs: number;
  private overflow = 0;
  private deliveries = 0;

  constructor(
    readonly revision: () => number,
    readonly clock: JobClock = jobClock()
  ) {
    this.startMs = clock.now();
  }

  view(): JobView {
    return new JobView(this, nextView++);
  }

  create(kind: TracedJobName, input: unknown, source?: THREE.Texture): JobTrace | undefined {
    if (this.traces.size >= LIMIT) {
      this.overflow++;
      return undefined;
    }
    const trace = createTrace(kind, input, source, this.clock);
    this.traces.set(trace, []);
    return trace;
  }

  source(buffer: ArrayBufferLike): JobTrace | null {
    return this.sourceOf(texelOrigin(buffer));
  }

  sourceOf(origin?: object): JobTrace | null {
    return (origin && this.sources.get(origin)) ?? null;
  }

  active(trace: JobTrace, view: number): JobDelivery | undefined {
    const uses = this.traces.get(trace);
    if (uses)
      for (let i = 0; i < uses.length; i++) {
        const use = uses[i]!;
        if (use.view === view && use.staleMs === null && use.deliveredMs !== null) return use;
      }
    return undefined;
  }

  request(trace: JobTrace, view: number, revision: number, requestedMs: number): JobDelivery | undefined {
    if (trace.record.id < this.firstJob) return undefined;
    const uses = this.traces.get(trace);
    const kept =
      uses?.find((use) => use.view === view && use.revision === revision && use.staleMs === null) ??
      this.active(trace, view);
    if (kept) return kept;
    if (this.deliveries >= LIMIT || (!this.traces.has(trace) && this.traces.size >= LIMIT)) {
      this.overflow++;
      return undefined;
    }
    // A participant may leave before application and return to the cached image later.
    if (!uses?.length) this.sources.set(trace.origin, trace);
    this.deliveries++;
    const delivery: JobDelivery = {
      index: uses?.length ?? 0,
      view,
      revision,
      requestedMs,
      deliveredMs: null,
      staleMs: null,
      firstUploadMs: null,
      lastUploadMs: null,
      uploadCpuMs: null,
      uploads: 0,
      uploadBytes: 0,
      firstFrame: null,
      frameRevision: null,
      frameMs: null,
    };
    if (uses) uses.push(delivery);
    else this.traces.set(trace, [delivery]);
    return delivery;
  }

  upload(job: number, use: JobDelivery, bytes: number, start: number, end: number): void {
    if (use.firstFrame !== null && use.lastUploadAtFrameMs === undefined)
      use.lastUploadAtFrameMs = use.lastUploadMs;
    use.firstUploadMs ??= start;
    use.lastUploadMs = end;
    use.uploadCpuMs = (use.uploadCpuMs ?? 0) + (end - start);
    use.uploads++;
    use.uploadBytes += bytes;
    if (this.events.length < EVENT_LIMIT)
      this.events.push({
        job,
        delivery: use.index,
        view: use.view,
        revision: use.revision,
        atMs: start,
        bytes,
        cpuMs: end - start,
      });
    else this.overflow++;
  }

  snapshot(events = false, pendingDraws?: Map<JobDelivery, JobDelivery>): JobReport {
    const jobs = [...this.traces].map(([trace, deliveries]) => ({
      ...trace.record,
      ...(trace.record.schedule && { schedule: { ...trace.record.schedule } }),
      attempts: trace.record.attempts.map((a) => ({ ...a })),
      deliveries: deliveries.map((d) => {
        const copy = { ...d };
        if (pendingDraws?.has(d)) pendingDraws.set(d, copy);
        return copy;
      }),
    }));
    return {
      version: 1,
      policy: { ...pageJobPolicy() },
      timeOrigin: this.clock.timeOrigin,
      startMs: this.startMs,
      endMs: this.clock.now(),
      revision: this.revision(),
      overflow: this.overflow,
      summary: summarizeJobs(jobs),
      jobs,
      ...(events && { uploads: this.events.map((event) => ({ ...event })) }),
    };
  }
}

export class JobInterest {
  private trace?: JobTrace;
  private use?: JobDelivery;
  private readonly requestedMs: number;
  private readonly revision: number;

  constructor(readonly view: JobView) {
    this.revision = view.recorder.revision();
    this.requestedMs = view.recorder.clock.now();
  }

  request(trace: JobTrace | undefined): JobDelivery | undefined {
    return trace && this.view.recorder.request(trace, this.view.id, this.revision, this.requestedMs);
  }

  start(trace: JobTrace | undefined): void {
    this.trace = trace;
    this.use = this.request(trace);
    if (this.use) this.view.holds(this.use).count++;
  }

  delivered(texture: THREE.Texture, slot?: object): void {
    if (this.use) this.view.delivered(texture, this.trace, this.use, slot);
  }

  release(): void {
    const use = this.use;
    if (!use) return;
    this.use = undefined;
    this.view.release(use);
  }
}

interface Hold {
  count: number;
  shown: boolean;
  source?: JobDelivery['frameSource'];
  frameJob?: number;
  padded?: JobTrace;
  group?: JobDelivery[];
}

export class JobView {
  readonly uploads = new JobUploads(this);
  readonly holds = perObject((_use: JobDelivery): Hold => ({ count: 0, shown: false }));
  private readonly groups = perObject((_trace: JobTrace): JobDelivery[] => []);
  private readonly uploaders = new WeakMap<object, JobDelivery>();
  // The same slot can have a new request, a padded image and a previous draw at once.
  private readonly slots = perObject((_trace: JobTrace) => new WeakMap<object, JobDelivery>());
  private readonly sampled = new Map<JobDelivery, JobDelivery>();
  private frame = 0;
  constructor(
    readonly recorder: JobRecorder,
    readonly id: number
  ) {}

  create(kind: TracedJobName, input: unknown, source?: THREE.Texture): JobTrace | undefined {
    return this.recorder.create(kind, input, source);
  }

  interest(): JobInterest {
    return new JobInterest(this);
  }

  delivered(
    texture: THREE.Texture,
    job?: JobTrace,
    request?: JobDelivery,
    slot?: object
  ): JobDelivery | undefined {
    const buffer = texelBuffer(texture);
    if (!buffer) return undefined;
    const trace = job ?? this.recorder.source(buffer);
    if (!trace) return undefined;
    const current = this.recorder.active(trace, this.id);
    const group = this.groups(trace);
    const exact = slot && this.slots(trace).get(slot);
    const use =
      request ??
      (exact?.staleMs === null && group.includes(exact) ? exact : undefined) ??
      group.find((d) => d.staleMs === null && !this.holds(d).shown) ??
      current ??
      this.recorder.request(trace, this.id, this.recorder.revision(), this.recorder.clock.now());
    if (!use) return undefined;
    if (job && texelOrigin(buffer) !== trace.origin) markTexels(texture, trace.origin);
    if (slot) this.slots(trace).set(slot, use);
    if (use.deliveredMs === null) {
      use.deliveredMs = this.recorder.clock.now();
      // Resident GL storage can still point to an old uploader after every holder leaves.
      if (!current) group.length = 0;
      this.holds(use).group = group;
      if (trace.inputOrigin) this.holds(use).padded = trace;
      group.push(use);
    }
    return use;
  }

  hold(texture: THREE.Texture, slot?: object): (() => void) | undefined {
    const use = this.delivered(texture, undefined, undefined, slot);
    if (use) this.holds(use).shown = true;
    return this.retain(use, slot);
  }

  // A draw extends an existing delivery. It cannot create one or claim another slot's request.
  holdDraw(texture: THREE.Texture, slot?: object): (() => void) | undefined {
    const buffer = texelBuffer(texture);
    return buffer && this.retain(this.delivery(this.recorder.source(buffer), slot), slot);
  }

  private delivery(trace: JobTrace | null, slot?: object): JobDelivery | undefined {
    if (!trace) return undefined;
    const exact = slot && this.slots(trace).get(slot);
    if (exact) return exact.staleMs === null ? exact : undefined;
    return this.recorder.active(trace, this.id);
  }

  private retain(use?: JobDelivery, slot?: object): (() => void) | undefined {
    if (!use || use.firstFrame !== null) return undefined;
    const held = this.holds(use);
    held.count++;
    const origin = held.padded?.inputOrigin;
    const source = origin && this.delivery(this.recorder.sourceOf(origin), slot);
    if (source) this.holds(source).count++;
    return () => {
      if (source) this.release(source);
      this.release(use);
    };
  }

  release(use: JobDelivery): void {
    const held = this.holds(use);
    held.count--;
    // A commit hands the build off to the shown texture or another holder in the same task.
    queueMicrotask(() => {
      if (!held.count && use.firstFrame === null) use.staleMs ??= this.recorder.clock.now();
    });
  }

  upload(buffer: ArrayBufferLike, bytes: number, start: number, end: number): JobDelivery | null {
    const binding = texelBinding(buffer);
    if (!binding) return null;
    const job = this.recorder.sourceOf(binding.origin);
    if (!job) return null;
    const use = this.recorder.active(job, this.id);
    if (!use) return null;
    this.recorder.upload(job.record.id, use, bytes, start, end);
    this.uploaders.set(binding, use);
    return use;
  }

  /** @perFrame */
  atlasSource(placement: object): JobDelivery | undefined {
    const binding = texelBinding(placement);
    return binding && this.sourceUse(this.recorder.sourceOf(binding.origin), this.uploaders.get(binding));
  }

  /** @perFrame */
  private sourceUse(job: JobTrace | null, owner?: JobDelivery): JobDelivery | undefined {
    if (job?.record.kind !== 'noise-texture-2d') return undefined;
    const group = this.groups(job);
    if (owner && this.holds(owner).group === group) return owner;
    // A CPU copy can reach an atlas without a separate WebGL submission.
    for (let i = 0; i < group.length; i++) if (group[i]!.staleMs === null) return group[i];
    return undefined;
  }

  /** @perFrame */
  begin(frame: number): void {
    // A replacement stage starts its own frame count while the view and recording continue.
    this.frame = Math.max(frame, this.frame + 1);
    this.uploads.beginFrame();
    this.sampled.clear();
  }

  sample(owner: JobDelivery, source?: JobDelivery['frameSource'], frameJob?: number): void {
    if (owner.view !== this.id || owner.firstFrame !== null) return;
    const group = this.holds(owner).group;
    if (!group) {
      if (owner.staleMs === null) this.sampled.set(owner, owner);
      return;
    }
    for (let i = 0; i < group.length; i++) {
      const use = group[i]!;
      if (use.firstFrame !== null || use.staleMs !== null || (source && this.sampled.has(use))) continue;
      const hold = this.holds(use);
      hold.source = source;
      hold.frameJob = frameJob;
      this.sampled.set(use, owner);
      if (hold.padded && !source) {
        const input = this.sourceUse(this.recorder.sourceOf(hold.padded.inputOrigin));
        if (input) this.sample(input, 'padded-atlas', hold.padded.record.id);
      }
    }
  }

  frameSnapshot(events: boolean): JobReport {
    if (!this.sampled.size) return this.recorder.snapshot(events);
    const frame = this.frame;
    const pending = new Map<JobDelivery, JobDelivery>();
    for (const use of this.sampled.keys()) pending.set(use, use);
    const report = this.recorder.snapshot(events, pending);
    // CanvasViewReport can run later in the same tick. Never include work from a later frame or GPU wait.
    queueMicrotask(() => {
      for (const [use, copy] of pending) {
        if (use.firstFrame !== frame) continue;
        copy.firstFrame = frame;
        copy.frameRevision = use.frameRevision;
        copy.frameMs = use.frameMs;
        if (use.uploadDelivery !== undefined) copy.uploadDelivery = use.uploadDelivery;
        if (use.frameSource) copy.frameSource = use.frameSource;
        if (use.frameJob !== undefined) copy.frameJob = use.frameJob;
        report.endMs = Math.max(report.endMs, use.frameMs!);
      }
    });
    return report;
  }

  private revision = 0;
  private drawnMs = 0;
  private readonly firstDraw = (owner: JobDelivery, use: JobDelivery): void => {
    if (owner !== use && owner.uploads) use.uploadDelivery = owner.index;
    const { source, frameJob } = this.holds(use);
    if (source) use.frameSource = source;
    if (frameJob !== undefined) use.frameJob = frameJob;
    use.frameMs = this.drawnMs;
    use.frameRevision = this.revision;
    use.firstFrame = this.frame;
  };

  /** @perFrame */
  drawn(revision: number): void {
    if (!this.sampled.size) return;
    this.drawnMs = this.recorder.clock.now();
    this.revision = revision;
    this.sampled.forEach(this.firstDraw);
    this.sampled.clear();
  }
}
