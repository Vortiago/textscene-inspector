import { useEffect } from 'react';
import { perObject } from '@textscene/utils/perObject';
import { isTypeUnknowable } from '../../parser/typeUnknowable.js';
import { sameElements } from '../../utils/sameElements.js';
import { liveTreeOf } from '../liveSceneTree.js';
import { nodeComponentRegistry } from '../NodeComponentRegistry.js';
import { rendersOwnVisual } from '../nodeSupport.js';
import { useLiveTreeSelection, type SharedLiveTree } from '../useLiveSceneTree.js';
import { useViewStatusStore } from './ViewStatusContext.js';

const pathsWithNoComponent = perObject(
  ({ roots, ctx }: SharedLiveTree): readonly string[] => {
    const paths: string[] = [];
    liveTreeOf(roots, ctx).fold<void, void>(undefined, ({ step, path }, _inherited, descend) => {
      if (!isTypeUnknowable(step.node) && rendersOwnVisual(step.node.type) === 'not-implemented')
        paths.push(path);
      descend();
    });
    return paths;
  },
  { stamp: () => nodeComponentRegistry.version }
);

/** Read from the live tree, not from the mounted nodes: no view mounts every branch of a scene. */
export function NoComponentReport(): null {
  const store = useViewStatusStore();
  const paths = useLiveTreeSelection(pathsWithNoComponent, sameElements);
  useEffect(() => {
    if (!store || !paths) return undefined;
    const ends = paths.map((path) => store.reportUndrawn(path, 'no-component'));
    return () => ends.forEach((end) => end());
  }, [store, paths]);
  return null;
}
