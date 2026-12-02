import { useEffect, useRef, type ReactNode } from 'react';
import type { Group, Object3D } from 'three';
import type { TscnNode } from '../../parser/types.js';
import { basisOfTransform3D, identityTransform3D, type Transform3D } from '../../godot/math/transform3d.js';
import type { RelayLocal } from '../../nodes/shared/remotetransform/remoteTransforms.js';
import { basisDeterminantOf, basisGetScaleAbs } from '../../godot/math/basis.js';
import { setMatrixFromTransform3D } from '../nodeTreeTransforms.js';
import { relayLocalKey } from '../../nodes/3d/skeleton3d/poseSample.js';
import { useBoneTransport } from '../contexts/AnimatedBonePosesContext.js';
import { useSelection } from '../contexts/SelectionContext.js';
import { applyNodeTransform, decomposeForR3F } from '../nodeTransform.js';
import { lookupDrawnObjects, type DrawnObjects } from '../drawnObjects.js';

/** A collapsed animated axis still draws its remaining columns. Keep that singular matrix directly. */
function applyLocal(target: Object3D, local?: Transform3D) {
  const parts = decomposeForR3F(local);
  const basis = local && basisOfTransform3D(local);
  if (local && basis && basisDeterminantOf(basis) === 0) {
    parts.scale = basisGetScaleAbs(basis);
    parts.updateMatrix = function () {
      setMatrixFromTransform3D(this.matrix, local).setPosition(this.position);
      this.matrixWorldNeedsUpdate = true;
    };
  }
  const order = target.rotation.order;
  target.rotation.order = 'XYZ';
  applyNodeTransform(target, parts);
  target.rotation.reorder(order);
}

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
          applyLocal(target, local);
        }
      }
      wroteLocal.current = move && !move.correction ? move : null;
    });
  });
  // paint-order-safe: this relay moves a Node3D above any descendant canvas item’s own paint group.
  return <group ref={visual}>{children}</group>;
}
