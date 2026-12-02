import type { ResourceProvider } from '@textscene/renderer';

/** Files a test edits, and the announcement of a change that a host's file watcher makes. */
export class EditableProvider implements ResourceProvider {
  private readonly files = new Map<string, string | ArrayBuffer>();
  private readonly watchers = new Set<(path: string) => void>();

  write(path: string, data: string | ArrayBuffer): void {
    this.files.set(path, data);
  }

  watch(listener: (path: string) => void): () => void {
    this.watchers.add(listener);
    return () => this.watchers.delete(listener);
  }

  /** Tells each watcher that the file at `path` changed. */
  changed(path: string): void {
    for (const listener of this.watchers) listener(path);
  }

  async loadResource(path: string): Promise<string | ArrayBuffer | null> {
    return this.files.get(path) ?? null;
  }
}
