/** The steps the running `tryRun` may still take. Null outside one, where a spend counts nothing. */
let stepsLeft: number | null = null;

class OutOfSteps extends Error {}

export interface GeometryWorkLimits {
  /** The steps one run may take. */
  readonly oneRun: number;
  /** The steps all runs may take together, before each needs a reserve. */
  readonly allRuns: number;
}

/**
 * A budget of steps that the runs of one caller share. A run does not start another.
 * @canonical Bound the work of polygon operations on user input
 */
export class GeometryWork {
  private spent = 0;
  private reserved = 0;

  constructor(private readonly limits: GeometryWorkLimits) {}

  /** Lets the next runs take `steps` together, whatever the runs before them spent. Ends the last reserve. */
  reserve(steps: number): void {
    this.reserved = steps;
  }

  /** What `run` gives, or null where it takes more steps than the limits allow. */
  tryRun<T>(run: () => T): T | null {
    const { oneRun, allRuns } = this.limits;
    const allowed = Math.min(oneRun, Math.max(allRuns - this.spent, this.reserved));
    stepsLeft = allowed;
    try {
      return run();
    } catch (error) {
      if (error instanceof OutOfSteps) return null;
      throw error;
    } finally {
      const taken = allowed - Math.max(stepsLeft, 0);
      this.spent += taken;
      this.reserved = Math.max(this.reserved - taken, 0);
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
