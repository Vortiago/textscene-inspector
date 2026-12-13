/** @canonical Wrap methods for a profiling session and release its callbacks when it stops */
export class ProfileHooks {
  private readonly undo: (() => void)[] = [];

  wrap<T extends object, K extends keyof T>(owner: T, key: K, hook: T[K]): void {
    const original = owner[key];
    if (typeof original !== 'function' || typeof hook !== 'function') return;
    const own = Object.hasOwn(owner, key);
    const restore = () => {
      if (owner[key] !== installed) return;
      if (own) owner[key] = original;
      else Reflect.deleteProperty(owner, key);
    };
    // A later wrapper can put this method back. Restore the original on its next direct call.
    let delegate = hook;
    const installed = function (this: T, ...args: unknown[]) {
      if (delegate === original) restore();
      return Reflect.apply(delegate, this, args);
    } as unknown as T[K];
    owner[key] = installed;
    this.undo.push(() => {
      delegate = original;
      restore();
    });
  }

  stop(): void {
    for (const restore of this.undo) restore();
    this.undo.length = 0;
  }
}
