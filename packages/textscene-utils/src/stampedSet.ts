/**
 * @canonical A set of objects that a frame empties and fills again, without garbage
 *   `Set.clear` allocates a new table each time, even for an empty set.
 */
export class StampedSet<Item extends object> {
  private readonly stamps = new WeakMap<Item, number>();
  private stamp = 1;

  /** Forgets every item by a new stamp, so the table and its entries stay for the next frame. */
  empty(): void {
    this.stamp++;
  }

  add(item: Item): void {
    this.stamps.set(item, this.stamp);
  }

  has(item: Item): boolean {
    return this.stamps.get(item) === this.stamp;
  }
}
