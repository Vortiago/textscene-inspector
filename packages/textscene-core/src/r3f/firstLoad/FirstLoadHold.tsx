import { useLayoutEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useViewWork } from '../../resources/ResourceLoaderContext.js';
import { useOptionalHierarchy } from '../contexts/HierarchyContext.js';
import { holdDrawsWith } from './firstLoadGate.js';
import { useFirstLoadGate } from './useFirstLoadGate.js';

/** Before every other subscriber, so each draw of the frame reads the frame's answer. */
const BEFORE_EVERY_PASS = -Infinity;

/** Holds the draws of its canvas until the first load of each scene it opens has settled (ADR-0119). */
export function FirstLoadHold() {
  const work = useViewWork();
  const gate = useFirstLoadGate(work, useOptionalHierarchy()?.scene);
  const gl = useThree((state) => state.gl);
  // A layout effect: R3F's loop can draw before the mount's passive effects run.
  useLayoutEffect(() => holdDrawsWith(gl, gate), [gl, gate]);
  useFrame(() => gate.advance(), BEFORE_EVERY_PASS);
  return null;
}
