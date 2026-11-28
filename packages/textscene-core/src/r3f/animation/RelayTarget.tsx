import { useEffect } from 'react';
import type { TscnNode } from '../../parser/types.js';
import type { Transform3D } from '../../godot/math/transform3d.js';
import { relayLocalKey } from '../../nodes/3d/skeleton3d/poseSample.js';
import { useBoneTransport } from '../contexts/AnimatedBonePosesContext.js';
import { useSelection } from '../contexts/SelectionContext.js';
import { applyNodeTransform, decomposeForR3F } from '../nodeTransform.js';
import { lookupDrawnObjects, type DrawnObjects } from '../drawnObjects.js';

/** A relay moved by a bone track writes the local transform of its actual drawn node. */
export function RelayTarget({ path, node }: { path: string; node: TscnNode }) {
  const store = useBoneTransport();
  const objects = useSelection().nodeObjectMap;
  // Subscribing again after a commit reapplies a held sample over the component's new file props.
  useEffect(() => {
    let found: DrawnObjects | null = null;
    const file = (node.properties as { transform?: Transform3D }).transform;
    return store.subscribe(relayLocalKey(path), (sample) => {
      found = lookupDrawnObjects(objects, [path], found);
      const target = found.objects[0];
      if (target) applyNodeTransform(target, decomposeForR3F(sample && 'origin' in sample ? sample : file));
    });
  });
  return null;
}
