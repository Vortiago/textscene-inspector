import { useEffect, useRef, type ReactNode } from 'react';
import type { Group } from 'three';
import type { TscnNode } from '../../parser/types.js';
import { identityTransform3D, type Transform3D } from '../../godot/math/transform3d.js';
import type { RelayLocal } from '../../nodes/shared/remotetransform/remoteTransforms.js';
import { declaredPoses } from './declaredPose';
import { relayLocalKey } from '../../nodes/3d/skeleton3d/poseSample.js';
import { useBoneTransport } from '../contexts/AnimatedBonePosesContext.js';
import { useSelection } from '../contexts/SelectionContext.js';
import { applyNodeTransform, applyPlacedParts, decomposeForR3F, placedLocalParts } from '../nodeTransform.js';
import { lookupDrawnObjects, type DrawnObjects } from '../drawnObjects.js';

/** A relay sets its target's local. Visual notification lag applies outside the node's own animated local. */
export function RelayTarget({ path, node, children }: { path: string; node: TscnNode; children: ReactNode }) {
  const store = useBoneTransport();
  const objects = useSelection().nodeObjectMap;
  const visual = useRef<Group>(null);
  const wroteLocal = useRef<RelayLocal | null>(null);
  // Subscribing again after a commit reapplies a held sample over the component's new file props.
  useEffect(() => {
    let found: DrawnObjects | null = null;
    const file = (node.properties as { transform?: Transform3D }).transform;
    return store.subscribe(relayLocalKey(path), (sample) => {
      const move = sample && 'correction' in sample ? sample : null;
      if (visual.current)
        applyNodeTransform(visual.current, decomposeForR3F(move?.correction ? move.transform : undefined));
      if (wroteLocal.current || (move && !move.correction)) {
        found = lookupDrawnObjects(objects, [path], found);
        const target = found.objects[0];
        if (target) {
          const local =
            move && !move.correction
              ? move.transform
              : (wroteLocal.current?.release?.(file ?? identityTransform3D()) ?? file);
          const declared = declaredPoses.get(target);
          if (declared) {
            declared.presented = !!(move && !move.correction);
            declared.file(target, local === file ? undefined : local);
          } else applyPlacedParts(target, placedLocalParts(local));
        }
      }
      wroteLocal.current = move && !move.correction ? move : null;
    });
  });
  // paint-order-safe: this relay moves a Node3D above any descendant canvas item’s own paint group.
  return <group ref={visual}>{children}</group>;
}
