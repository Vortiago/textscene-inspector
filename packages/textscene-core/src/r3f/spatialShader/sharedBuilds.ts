interface Shared<T> {
  readonly built: T;
  holders: number;
}

type Owners = readonly object[];

/**
 * One build for each chain of owners, by identity, and text of options, as Godot keeps one per material.
 * @canonical Share one translated material between the surfaces of one material resource
 */
export class SharedBuilds<T> {
  /** Written only by `get` and `hold`: an entry goes when its last holder lets go. */
  private readonly roots = new WeakMap<object, unknown>();

  constructor(private readonly dispose: (built: T) => void) {}

  /** The build for `owners` and `options`, built by `build` when there is none. */
  get(owners: Owners, options: string, build: () => T): T {
    const shared = this.buildsOf(owners);
    let entry = shared.get(options);
    if (!entry) {
      entry = { built: build(), holders: 0 };
      shared.set(options, entry);
    }
    return entry.built;
  }

  // A hold after the last release puts the build back: StrictMode runs a cleanup, then the effect again.
  /** Counts one holder of `built`, the build `get` gave, and returns its release, which disposes the last. */
  hold(owners: Owners, options: string, built: T): () => void {
    const shared = this.buildsOf(owners);
    const entry = shared.get(options) ?? { built, holders: 0 };
    shared.set(options, entry);
    entry.holders++;
    return () => {
      if (--entry.holders > 0) return;
      shared.delete(options);
      this.dispose(entry.built);
    };
  }

  private buildsOf(owners: Owners): Map<string, Shared<T>> {
    let level: WeakMap<object, unknown> = this.roots;
    for (const owner of owners.slice(0, -1)) {
      if (!level.has(owner)) level.set(owner, new WeakMap());
      level = level.get(owner) as WeakMap<object, unknown>;
    }
    const last = owners.at(-1)!;
    if (!level.has(last)) level.set(last, new Map());
    return level.get(last) as Map<string, Shared<T>>;
  }
}
