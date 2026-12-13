/** @canonical Reuse recent shader syntax by structural match without serialising the text or defines */
export class RecentSyntax<T> {
  private readonly entries: T[] = [];

  constructor(private readonly limit: number) {}

  /** A miss evicts the least recent entry only after a successful build. */
  read(matches: (entry: T) => boolean, build: () => T): T {
    const index = this.entries.findIndex(matches);
    if (index === 0) return this.entries[0]!;
    const entry = index < 0 ? build() : this.entries.splice(index, 1)[0]!;
    this.entries.unshift(entry);
    if (this.entries.length > this.limit) this.entries.pop();
    return entry;
  }
}
