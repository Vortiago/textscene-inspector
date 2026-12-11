import { useEffect, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useViewWork } from '../../resources/ResourceLoaderContext.js';
import { FirstLoadGate, holdDrawsWith } from './firstLoadGate.js';

/** Before every other subscriber, so each draw of the frame reads the frame's answer. */
const BEFORE_EVERY_PASS = -Infinity;

/** Holds the draws of its canvas until the view's first load has settled (ADR-0119). */
export function FirstLoadHold() {
  const work = useViewWork();
  const gl = useThree((state) => state.gl);
  const [gate] = useState(() => new FirstLoadGate(work));
  useEffect(() => holdDrawsWith(gl, gate), [gl, gate]);
  useFrame(() => gate.advance(), BEFORE_EVERY_PASS);
  return null;
}
