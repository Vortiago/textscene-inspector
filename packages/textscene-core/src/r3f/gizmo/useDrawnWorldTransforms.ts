/**
 * The world transforms of the nodes a gizmo reads at live paths, as the previewer draws them: the
 * object `NodeDispatcher` mounts for each path, with its ancestors, instances and GLB frames. A
 * path whose node is not mounted, or is no Node3D, reads as null.
 */

import { useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Transform3D } from '../../godot/math/transform3d.js';
import { sameTransform3D } from '../../godot/math/transform3d.js';
import { lookupDrawnObjects, type DrawnObjects, type Paths } from '../drawnObjects.js';
import { useOptionalSelection } from '../contexts/SelectionContext.js';
import { realGlobalTransform3D } from '../nodeTreeTransforms.js';
import { sameElements } from '../../utils/sameElements.js';

type Transforms = readonly (Transform3D | null)[];

function sameTransforms(a: Transforms, b: Transforms): boolean {
  return sameElements(a, b, sameOptionalTransform);
}

function sameOptionalTransform(a: Transform3D | null, b: Transform3D | null): boolean {
  return a === null || b === null ? a === b : sameTransform3D(a, b);
}

/** The transform of each tracked object, and the world matrix it was read at. */
interface ReadAt {
  objects: DrawnObjects['objects'];
  elements: (number[] | null)[];
  transforms: (Transform3D | null)[];
}

/**
 * The world transform of the node at each live path, null for a path that names nothing drawn.
 * The transforms re-read every frame, since an animation moves a node with no render of its owner,
 * and the hook sets state only when one changes.
 */
export function useDrawnWorldTransforms(paths: Paths): Transforms {
  const registry = useOptionalSelection()?.nodeObjectMap ?? null;
  const [transforms, setTransforms] = useState<Transforms>([]);
  /** Written only by the frame below, with each transforms it sets: the state it last asked for. */
  const shown = useRef<Transforms>(transforms);
  const lookup = useRef<DrawnObjects | null>(null);
  // The world matrix each transform was read at, so a frame where nothing moved builds no transform.
  const read = useRef<ReadAt | null>(null);

  useFrame(() => {
    if (registry === null) return;
    lookup.current = lookupDrawnObjects(registry, paths, lookup.current);
    const { objects } = lookup.current;
    if (read.current?.objects !== objects) read.current = readAtNone(objects);
    let hasMoved = false;
    for (let i = 0; i < objects.length; i++) if (readMoved(read.current, i)) hasMoved = true;
    if (hasMoved || transforms.length !== objects.length) {
      // eslint-disable-next-line frame/no-garbage -- React state takes a new array, and only on a move
      const next = read.current.transforms.slice();
      if (sameTransforms(shown.current, next)) return;
      shown.current = next;
      // eslint-disable-next-line state/no-frame-handoff -- frame-late until the per-frame React state issue moves it to a ref
      setTransforms(next);
    }
  });

  return transforms;
}

/** @notPerFrame a read record is made when the drawn objects change */
function readAtNone(objects: DrawnObjects['objects']): ReadAt {
  return {
    objects,
    elements: new Array<null>(objects.length).fill(null),
    transforms: new Array<null>(objects.length).fill(null),
  };
}

function copyElements(from: ArrayLike<number>, into: number[]): number[] {
  for (let i = 0; i < from.length; i++) into[i] = from[i]!;
  return into;
}

/** Reads the transform of object `i` again, true when its world matrix moved since the last read. */
function readMoved(read: ReadAt, i: number): boolean {
  const object = read.objects[i];
  if (!object) return false;
  object.updateWorldMatrix(true, false);
  const now = object.matrixWorld.elements;
  const before = read.elements[i];
  if (before && sameElements(before, now)) return false;
  read.elements[i] = copyElements(now, before ?? []);
  read.transforms[i] = realGlobalTransform3D(object);
  return true;
}
