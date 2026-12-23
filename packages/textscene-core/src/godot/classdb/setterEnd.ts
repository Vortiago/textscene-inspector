/** One end of the range that a setter takes. */
export interface SetterEnd {
  readonly at: number;
  /** `<=`, not `<`: the endpoint is refused too. */
  readonly exclusive?: boolean;
}

/** @canonical Whether a value lies past one end of the range that a setter takes */
export function isPastEnd(value: number, side: 'min' | 'max', { at, exclusive }: SetterEnd): boolean {
  if (exclusive && value === at) return true;
  return side === 'min' ? value < at : value > at;
}
