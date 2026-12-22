import { useCallback, useEffect, useMemo, useRef } from 'react';
import type * as THREE from 'three';
import type { Transform3D } from '../../../godot/math/transform3d.js';
import { useAnimatedBonePoses } from '../../../r3f/contexts/AnimatedBonePosesContext.js';
import { applyNodeTransform, placedLocalParts } from '../../../r3f/nodeTransform.js';
import type { BoneSample } from './poseSample.js';

/** Where a node that rides a skeleton bone stands, under each pose a clip pushes on the skeleton. */
export interface BoneSeat {
  /** The skeleton whose pushed poses move the seat, or null where it holds the file pose. */
  posePath: string | null;
  /** The local transform under `pose`, where null is the file pose. */
  localUnder(pose: BoneSample | null): Transform3D;
}

/**
 * The group of a node on `seat`, else on `authored`, which a pushed pose moves in place with no render.
 * @canonical Stand a group on a bone seat that follows the poses pushed on its skeleton
 */
export function useSeatedGroup(seat: BoneSeat | undefined, authored: Transform3D | undefined) {
  const parts = useMemo(() => placedLocalParts(seat ? seat.localUnder(null) : authored), [seat, authored]);
  const poses = useAnimatedBonePoses();
  const group = useRef<THREE.Group>(null);
  // Held for a re-render, which applies the file pose again: a paused clip pushes nothing after it.
  const held = useRef<BoneSample | null>(null);
  const applyPose = useCallback(
    (pose: BoneSample | null) => {
      if (!seat || !group.current) return;
      applyNodeTransform(group.current, placedLocalParts(seat.localUnder(pose)));
    },
    [seat]
  );
  // R3F skips props equal to the last render's, so a new seat re-poses from the file here first.
  useEffect(() => {
    held.current = null;
    if (group.current) applyNodeTransform(group.current, parts);
    if (!seat?.posePath) return;
    return poses.subscribe(seat.posePath, (pose) => {
      held.current = pose;
      applyPose(pose);
    });
  }, [seat, parts, poses, applyPose]);
  // After a render's props, the held pose goes back on top of them.
  useEffect(() => {
    if (held.current !== null) applyPose(held.current);
  });
  return { group, parts };
}
