import { lazy, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Label3DProperties } from './types';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { node3dGroupSpread, transformFromNode3DProperties } from '../../../r3f/nodeTransform';
import { useViewShow } from '../../../r3f/viewShow/ViewShowContext';
import { FramePoint } from '../../../r3f/components/NodeAabb';
import { PendingSuspense } from '../../../resources/PendingSuspense';

// This file imports nothing from the shaping engine, so the engine stays out of the
// static closure `r3f/nodes/index.ts` pulls eagerly.
const LabelGlyphs = lazy(() => import('./LabelGlyphs'));

export function Label3D({ node, children }: NodeComponentProps) {
  const { labels: showLabels } = useViewShow();
  const properties = node.properties as Label3DProperties;
  const transform = useMemo(() => transformFromNode3DProperties(properties), [properties]);

  const groupRef = useRef<THREE.Group | null>(null);

  // On by default to match Godot (the ADR-0008 amendment). The Labels toggle
  // hides it, and a marker group still positions any children and stays selectable.
  if (!showLabels) {
    return (
      <group name={node.name} {...node3dGroupSpread(transform)}>
        {children}
      </group>
    );
  }

  return (
    <>
      <group
        ref={groupRef}
        name={node.name}
        {...node3dGroupSpread(transform)}
        userData={{ billboardMode: properties.billboard, isLabel3D: true }}
      >
        {/* `LabelGlyphs` holds its own pending load until the font loads. */}
        <PendingSuspense>
          <LabelGlyphs nodeRef={groupRef} properties={properties} />
        </PendingSuspense>
        {/* A point, not a box: Godot and the previewer both shape the text after the first camera fit. */}
        <FramePoint />
      </group>
      {/* Descendants sit in a sibling group with the same transform: `billboard`
          rewrites the label group's world matrix every frame, and in Godot it is a
          shader effect that never spins the node's children. */}
      {children === undefined ? null : <group {...node3dGroupSpread(transform)}>{children}</group>}
    </>
  );
}
