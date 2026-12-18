import { useMemo, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import type { LiveRows } from '../particles3d/liveRows';
import { PARTICLE_INSTANCE_FLOATS } from '../../../godot/scene/cpuParticles.js';
import { copyInstances, type PreparedCopy } from './instanceCopy';
import type { LiveGpuPose } from './useSettledParticles';

/** The rows a draw reads and the pose they were last copied from. */
export interface CopiedPose {
  readonly live: LiveGpuPose;
  readonly copy: PreparedCopy;
  /** Every slot of the amount, `sections` rows each: Godot draws the whole amount, a dead slot hidden. */
  readonly rows: LiveRows;
  copiedVersion: number;
}

/**
 * The rows of `live` under `copy`, copied now for the first draw. `PoseCopy` keeps them current.
 * @canonical The drawn rows of a live GPU particle pose
 */
export function useCopiedPose(live: LiveGpuPose, copy: PreparedCopy, sections: number): CopiedPose {
  const { amount } = copy;
  const rows = useMemo<LiveRows>(
    () => ({ rows: new Float32Array(amount * sections * PARTICLE_INSTANCE_FLOATS), version: 0 }),
    [amount, sections]
  );
  return useMemo(() => {
    const copied = { live, copy, rows, copiedVersion: live.version - 1 };
    copyNewPose(copied);
    return copied;
  }, [live, copy, rows]);
}

/** Copies each new pose in its frame. Mount it before the draws that write the rows, so they see it. */
export function PoseCopy({ pose }: { pose: CopiedPose }) {
  const [current] = useState(() => ({ pose }));
  current.pose = pose;
  useFrame(() => copyNewPose(current.pose));
  return null;
}

/** @perFrame */
function copyNewPose(copied: CopiedPose): void {
  if (copied.live.version === copied.copiedVersion) return;
  copied.copiedVersion = copied.live.version;
  copyInstances(copied.live.pose, copied.copy, copied.rows.rows);
  copied.rows.version++;
}
