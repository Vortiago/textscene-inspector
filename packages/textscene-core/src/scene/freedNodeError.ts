/** A node a new text or a load freed, so a call on it has nothing to act on. */
export class FreedNodeError extends Error {
  constructor(path: string, cause: string) {
    super(`expected a node inside the tree at ${path}, found it freed by ${cause}`);
    this.name = 'FreedNodeError';
  }
}
