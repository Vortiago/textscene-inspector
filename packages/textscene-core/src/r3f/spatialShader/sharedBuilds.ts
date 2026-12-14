interface Shared<T> {
  readonly built: T;
  dispose(): void;
}

type Owners = readonly object[];

/**
 * One build for each chain of owners, by identity, and text of options, as Godot keeps one per material.
 * @canonical Share one translated material between the surfaces of one material resource
 */
export class SharedBuilds<T> {
  /** Entries live from the first build until its last holder releases it. */
  private readonly roots = new WeakMap<object, unknown>();

  constructor(private readonly dispose: (built: T) => void) {}

  /** One disposable per build. A null owner list gives a surface its own build. */
  get(owners: Owners | null, options: string, build: () => T): Shared<T> {
    const shared = owners ? this.buildsOf(owners) : null;
    const known = shared?.get(options);
    if (known) return known;
    const built = build();
    const entry = {
      built,
      dispose: () => {
        shared?.delete(options);
        this.dispose(built);
      },
    };
    shared?.set(options, entry);
    return entry;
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
