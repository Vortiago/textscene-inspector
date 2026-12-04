/** A value built once for each key and shared by its holders, as Godot shares one shader. */
export class SharedCompiles<Value> {
  /** Written only by `hold` and its release. A key leaves with its last holder. */
  private readonly held = new Map<string, { readonly value: Value; holders: number }>();

  /** The value of `key`, made on the first hold, and the call that lets go; the last release disposes it. */
  hold(
    key: string,
    make: () => Value,
    dispose: (value: Value) => void
  ): { value: Value; release: () => void } {
    const held = this.held.get(key) ?? { value: make(), holders: 0 };
    this.held.set(key, held);
    held.holders += 1;
    let isReleased = false;
    const release = () => {
      if (isReleased) return;
      isReleased = true;
      held.holders -= 1;
      if (held.holders > 0) return;
      this.held.delete(key);
      dispose(held.value);
    };
    return { value: held.value, release };
  }
}
