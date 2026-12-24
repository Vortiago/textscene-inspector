import { useEffect, useRef, type ReactNode } from 'react';
import type { Group } from 'three';
import type { TscnNode } from '../../parser/types.js';
import { identityTransform3D, type Transform3D } from '../../godot/math/transform3d.js';
import type { RelayLocal } from '../../nodes/shared/remotetransform/remoteTransforms.js';
import { applyRelayPose, declaredPoses } from './declaredPose';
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
      const written = move && !move.correction ? move : null;
      if (visual.current)
        applyNodeTransform(visual.current, decomposeForR3F(move?.correction ? move.transform : undefined));
      const previous = wroteLocal.current;
      wroteLocal.current = written;
      if (!previous && !written) return;
      let sampled: Transform3D | undefined;
      if (previous?.track !== written?.track) {
        sampled = previous?.track?.release(file ?? identityTransform3D());
        written?.track?.show();
      }
      found = lookupDrawnObjects(objects, [path], found);
      const target = found.objects[0];
      if (!target) return;
      const local = written ? written.transform : (sampled ?? file);
      const declared = declaredPoses.get(target);
      if (declared) applyRelayPose(target, declared, local === file ? undefined : local, !!written);
      else applyPlacedParts(target, placedLocalParts(local));
    });
  });
  // paint-order-safe: this relay moves a Node3D above any descendant canvas item’s own paint group.
  return <group ref={visual}>{children}</group>;
}
