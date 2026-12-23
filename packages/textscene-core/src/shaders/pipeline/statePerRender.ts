/**
 * One state for each render or draw inside another one, so a draw keeps its own while the inner one draws.
 *
 * @canonical Keep a state for each render inside a render
 */
export class StatePerRender<State> {
  private readonly states: State[] = [];
  private depth = 0;

  constructor(private readonly emptyState: () => State) {}

  /** The state of the innermost render or draw that entered. */
  now(): State {
    return (this.states[this.depth] ??= this.emptyState());
  }

  enter(): void {
    this.depth++;
  }

  leave(): void {
    this.depth--;
  }
}
