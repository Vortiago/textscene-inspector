import type { ViewWork } from '../resources/viewWork.js';
import { subscribeToNothing } from '@textscene/utils/subscribeToNothing';

export interface PendingSceneWork {
  resources: number;
  textures: number;
  fonts: number;
  modules: number;
}

/**
 * Fills `into` when given, so a per-frame caller allocates nothing.
 * @perFrame
 */
export function pendingSceneWork(
  work: ViewWork | null,
  into: PendingSceneWork = { resources: 0, textures: 0, fonts: 0, modules: 0 }
): PendingSceneWork {
  into.resources = work?.resources.pending() ?? 0;
  into.textures = work?.textures.pending() ?? 0;
  into.fonts = work?.fonts.pending() ?? 0;
  into.modules = work?.modules.pending() ?? 0;
  return into;
}

/**
 * Reads the counts in place, so a snapshot that runs on every render allocates nothing.
 *
 * @canonical Whether a view has work in flight
 * @perFrame
 */
export function isViewWorking(work: ViewWork | null): boolean {
  return (
    work !== null &&
    work.resources.pending() + work.textures.pending() + work.fonts.pending() + work.modules.pending() > 0
  );
}

/** @perFrame */
function begunWork(work: ViewWork | null): number {
  if (work === null) return 0;
  return work.resources.begun() + work.textures.begun() + work.fonts.begun() + work.modules.begun();
}

/**
 * @canonical Whether a view began work between two frames, such as a load that ended before the next one
 */
export class WorkBetweenFrames {
  /** The work begun by the end of the last frame. */
  private begun: number;

  constructor(private readonly work: ViewWork | null) {
    this.begun = begunWork(work);
  }

  /** @perFrame asked once a frame, before it draws */
  takeBegun(): boolean {
    const begunBefore = this.begun;
    this.endFrame();
    return this.begun !== begunBefore;
  }

  /** Leaves out the work a frame begins as it draws, as an occluder that moves does in each. @perFrame */
  endFrame(): void {
    this.begun = begunWork(this.work);
  }
}

/**
 * A null view subscribes to nothing.
 *
 * @canonical Subscribing to every work count of a view
 */
export function subscribeSceneWork(work: ViewWork | null, onChange: () => void): () => void {
  if (!work) return subscribeToNothing();
  const stops = [work.resources, work.textures, work.fonts, work.modules].map((count) =>
    count.subscribe(onChange)
  );
  return () => stops.forEach((stop) => stop());
}

export function isSamePendingWork(a: PendingSceneWork, b: PendingSceneWork): boolean {
  return (
    a.resources === b.resources && a.textures === b.textures && a.fonts === b.fonts && a.modules === b.modules
  );
}

/** @perFrame */
export function hasPendingWork({ resources, textures, fonts, modules }: PendingSceneWork): boolean {
  return resources + textures + fonts + modules > 0;
}

export function describePendingWork({ resources, textures, fonts, modules }: PendingSceneWork): string {
  const kinds = [
    countOf(resources, 'resource'),
    countOf(textures, 'texture'),
    countOf(fonts, 'font'),
    countOf(modules, 'module'),
  ].filter((kind) => kind !== null);
  return kinds.length < 2 ? (kinds[0] ?? '') : `${kinds.slice(0, -1).join(', ')} and ${kinds.at(-1)}`;
}

function countOf(count: number, noun: string): string | null {
  if (count === 0) return null;
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}
