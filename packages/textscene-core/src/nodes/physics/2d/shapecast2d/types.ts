import type { Cast2DProperties } from '../shared/parseCast2D';

export interface ShapeCast2DProperties extends Cast2DProperties {
  /** A reference to the Shape2D that the cast sweeps. */
  shape?: string;
}
