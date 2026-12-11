import { useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useViewWork } from '../../resources/ResourceLoaderContext.js';
import { useOptionalHierarchy } from '../contexts/HierarchyContext.js';
import { holdDrawsWith } from './firstLoadGate.js';
import { useFirstLoadGate } from './useFirstLoadGate.js';
import { uncullEveryObject } from './unculledFrame.js';

/** Before every other subscriber, so each draw of the frame reads the frame's answer. */
const BEFORE_EVERY_PASS = -Infinity;

/** Holds its canvas's draws until each scene's first load settles (ADR-0119, ADR-0121). */
export function FirstLoadHold() {
  const work = useViewWork();
  const gate = useFirstLoadGate(work, useOptionalHierarchy()?.scene);
  const gl = useThree((state) => state.gl);
  // A layout effect: R3F's loop can draw before the mount's passive effects run.
  useLayoutEffect(() => holdDrawsWith(gl, gate), [gl, gate]);
  const scene = useThree((state) => state.scene);
  const restoreCulling = useRef<(() => void) | null>(null);
  // Restored in the next frame, not after the draws: a positive priority would take R3F's render over.
  useFrame(() => {
    restoreCulling.current?.();
    restoreCulling.current = null;
    gate.advance();
    if (gate.isOpening) restoreCulling.current = uncullEveryObject(scene);
  }, BEFORE_EVERY_PASS);
  return null;
}
