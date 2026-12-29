/**
 * One state for each render or draw inside another one, so a draw keeps its own while the inner one draws.
 *
 * @canonical Keep a state for each render inside a render
 */
export class StatePerRender<State> {
  private readonly states: State[] = [];
  private depth = 0;

  constructor(private readonly emptyState: () => State) {}

  /** Add the number of nested renders to the current draw depth to select the state. */
  now(nestedRenders = 0): State {
    const level = this.depth + nestedRenders;
    return (this.states[level] ??= this.emptyState());
  }

  enter(): void {
    this.depth++;
  }

  /** Return the state for cleanup. A view that never used this slot needs no allocation. */
  leave(nestedRenders = 0): State | undefined {
    const level = this.depth + nestedRenders;
    this.depth--;
    return this.states[level];
  }
}
