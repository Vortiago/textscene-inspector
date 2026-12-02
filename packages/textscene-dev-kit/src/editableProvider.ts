/** A host's resource provider over files a test edits, with gates that hold the next read of a path. */
export class EditableProvider {
  private readonly files = new Map<string, string | ArrayBuffer>();
  private readonly gates = new Map<string, Promise<void>>();
  private readonly openers = new Map<string, () => void>();
  private readonly watchers = new Set<(path: string) => void>();

  write(path: string, data: string | ArrayBuffer): void {
    this.files.set(path, data);
  }

  remove(path: string): void {
    this.files.delete(path);
  }

  watch(listener: (path: string) => void): () => void {
    this.watchers.add(listener);
    return () => this.watchers.delete(listener);
  }

  /** Tells each watcher that the file at `path` changed, as a host's file watcher does. */
  changed(path: string): void {
    for (const listener of this.watchers) listener(path);
  }

  watcherCount(): number {
    return this.watchers.size;
  }

  /** Holds the next read of `path` until `release(path)`. */
  hold(path: string): void {
    this.gates.set(path, new Promise((resolve) => this.openers.set(path, resolve)));
  }

  release(path: string): void {
    this.openers.get(path)?.();
    this.openers.delete(path);
  }

  async loadResource(path: string): Promise<string | ArrayBuffer | null> {
    const gate = this.gates.get(path);
    if (gate) {
      this.gates.delete(path);
      // The answer is the file as it was when the read began.
      const before = this.files.get(path) ?? null;
      await gate;
      return before;
    }
    return this.files.get(path) ?? null;
  }
}
