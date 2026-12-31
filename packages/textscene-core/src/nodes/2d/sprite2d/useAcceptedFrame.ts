import { useRef } from 'react';

/** The last of the frames a track pushes that a sheet of `count` takes, or null while it took none. */
// sprite_2d.cpp:296, sprite_2d.cpp:322-366
export function useAcceptedFrame(pushed: number | null, count: number): number | null {
  const accepted = useRef<number | null>(null);
  if (pushed === null || (pushed >= 0 && pushed < count)) accepted.current = pushed;
  else if (accepted.current !== null && accepted.current >= count) accepted.current = 0;
  return accepted.current;
}
