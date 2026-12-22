/**
 * One state for each render inside a render, so a draw keeps its own while the render inside it draws.
 *
 * @canonical Keep a state for each render inside a render
 */
export class StatePerRender<State> {
  private readonly states: State[] = [];
  private depth = 0;

  constructor(private readonly emptyState: () => State) {}

  /** The state of the render in progress. */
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
