/** One end of the range that a setter takes. */
export interface SetterEnd {
  readonly at: number;
  /** `<=`, not `<`: the endpoint is refused too. */
  readonly exclusive?: boolean;
  /** The setter stores `at` for a value past it, so it takes an `at` that float32 rounds past itself. */
  readonly clamps?: boolean;
}

/** @canonical Whether a value lies past one end of the range that a setter takes */
export function isPastEnd(value: number, side: 'min' | 'max', { at, exclusive }: SetterEnd): boolean {
  if (exclusive && value === at) return true;
  return side === 'min' ? value < at : value > at;
}
