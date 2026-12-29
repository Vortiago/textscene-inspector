/** The steps the running `tryRun` may still take. Null outside one, where a spend counts nothing. */
let stepsLeft: number | null = null;

class OutOfSteps extends Error {}

export interface GeometryWorkLimits {
  /** The steps one run may take. */
  readonly oneRun: number;
  /** The steps all runs may take together. */
  readonly allRuns: number;
}

/**
 * A budget of steps that the runs of one caller share. A run does not start another.
 * @canonical Bound the work of polygon operations on user input
 */
export class GeometryWork {
  private spent = 0;

  constructor(private readonly limits: GeometryWorkLimits) {}

  /** What `run` gives, or null where it takes more steps than the limits allow. */
  tryRun<T>(run: () => T): T | null {
    const { oneRun, allRuns } = this.limits;
    const allowed = Math.min(oneRun, allRuns - this.spent);
    stepsLeft = allowed;
    try {
      return run();
    } catch (error) {
      if (error instanceof OutOfSteps) return null;
      throw error;
    } finally {
      this.spent += allowed - Math.max(stepsLeft, 0);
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
