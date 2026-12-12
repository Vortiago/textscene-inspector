import { useState } from 'react';
import type { ViewWork } from '../../resources/viewWork.js';
import { FirstLoadGate } from './firstLoadGate.js';

interface Gated {
  readonly work: ViewWork | null;
  readonly scene: object | undefined;
  readonly gate: FirstLoadGate;
}

/** The gate of `scene`'s first load. In state, not a memo: React may drop a memo, which holds again. */
export function useFirstLoadGate(work: ViewWork | null, scene: object | undefined): FirstLoadGate {
  const [gated, setGated] = useState<Gated>(() => ({ work, scene, gate: new FirstLoadGate(work) }));
  if (gated.work === work && gated.scene === scene) return gated.gate;
  const next = { work, scene, gate: new FirstLoadGate(work) };
  setGated(next);
  return next.gate;
}
