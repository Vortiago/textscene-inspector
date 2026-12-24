import type { NodePatch, PatchLookup } from '../../../r3f/nodePatch.js';

interface ReplacedPatch {
  readonly push: number;
  /** Undefined where the push gave its target a first patch. */
  readonly patch: NodePatch | undefined;
}

/** The patches of one replay, readable as they stood after any of its pushes with no copy of them all. */
export class PushHistory {
  /** The pushes the replay has made. Only {@link record} counts it up. */
  count = 0;
  private readonly replaced = new Map<string, ReplacedPatch[]>();

  constructor(private readonly patches: PatchLookup) {}

  /** Counts a push that moved the node at `path`, whose patch was `before`. */
  record(path: string, before: NodePatch | undefined): void {
    const replaced = { push: this.count++, patch: before };
    const older = this.replaced.get(path);
    if (older) older.push(replaced);
    else this.replaced.set(path, [replaced]);
  }

  /** The patches as they stood after the first `count` pushes. */
  after(count: number): PatchLookup {
    return { get: (path) => this.patchAfter(path, count) };
  }

  private patchAfter(path: string, count: number): NodePatch | undefined {
    const replaced = this.replaced.get(path);
    let patch = this.patches.get(path);
    // From the newest: a relay cycle notifies its visuals on each flush, so few pushes follow the last.
    for (let i = (replaced?.length ?? 0) - 1; i >= 0 && replaced![i]!.push >= count; i--) {
      patch = replaced![i]!.patch;
    }
    return patch;
  }
}
