/**
 * React state a frame writes, rendered before that frame draws. A plain setter renders after the
 * draw, so the frame shows the old value and the next one the new (#2426).
 */

import { useCallback, useRef, useState } from 'react';
import { flushSync } from '@react-three/fiber';

/** The value and its writer. A write of the value already written renders nothing. */
export function useFrameState<T>(initial: T): readonly [T, (value: T) => void] {
  const [value, setValue] = useState(initial);
  /** Written only by `write`: the value React renders next. */
  const written = useRef(initial);
  const apply = useCallback(() => setValue(written.current), []);
  const write = useCallback(
    (next: T) => {
      if (Object.is(next, written.current)) return;
      written.current = next;
      flushSync(apply);
    },
    [apply]
  );
  return [value, write];
}
