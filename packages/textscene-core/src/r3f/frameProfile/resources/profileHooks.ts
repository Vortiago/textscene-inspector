/** @canonical Replace methods for a profiling session and restore only the hooks it still owns */
export class ProfileHooks {
  private readonly undo: (() => void)[] = [];
  active = true;

  replace<T extends object, K extends keyof T>(owner: T, key: K, hook: T[K]): void {
    const original = owner[key];
    if (typeof original !== 'function') return;
    const own = Object.hasOwn(owner, key);
    owner[key] = hook;
    this.undo.push(() => {
      if (owner[key] !== hook) return;
      if (own) owner[key] = original;
      else Reflect.deleteProperty(owner, key);
    });
  }

  stop(): void {
    this.active = false;
    for (const restore of this.undo) restore();
    this.undo.length = 0;
  }
}
