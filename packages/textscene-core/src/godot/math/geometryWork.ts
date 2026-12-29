/** The steps the running `tryRun` may still take. Null outside one, where a spend counts nothing. */
let stepsLeft: number | null = null;

class OutOfSteps extends Error {}

/**
 * A budget of steps that the runs of one caller share. A run does not start another.
 * @canonical Bound the work of polygon operations on user input
 */
export class GeometryWork {
  constructor(private stepsOfAllRuns: number) {}

  /** What `run` gives, or null where it takes more than `stepsAtMost` steps or than the budget holds. */
  tryRun<T>(stepsAtMost: number, run: () => T): T | null {
    const allowed = Math.min(stepsAtMost, this.stepsOfAllRuns);
    stepsLeft = allowed;
    try {
      return run();
    } catch (error) {
      if (error instanceof OutOfSteps) return null;
      throw error;
    } finally {
      this.stepsOfAllRuns -= allowed - Math.max(stepsLeft, 0);
      stepsLeft = null;
    }
  }
}

/**
 * Counts `steps` against the running budget, which ends the run past it.
 * @canonical Spend the work of a polygon operation
 */
export function spendGeometryWork(steps: number): void {
  if (stepsLeft === null) return;
  stepsLeft -= steps;
  if (stepsLeft < 0) throw new OutOfSteps();
}
