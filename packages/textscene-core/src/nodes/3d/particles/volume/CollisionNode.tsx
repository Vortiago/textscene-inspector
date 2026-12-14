import { useViewQuality } from '../../../../r3f/viewShow/ViewShowContext';
import { useMemo, useRef } from 'react';
import type * as THREE from 'three';
import type { Aabb } from '../../../../godot/math/aabb';
import type { Transform3D } from '../../../../godot/math/transform3d';
import { NodeAabb } from '../../../../r3f/components/NodeAabb';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { PluginGizmo } from '../../../../r3f/gizmo/PluginGizmo';
import { useSceneParticleCollision } from '../../../../r3f/particleCollisions/sceneParticleCollisions';
import { useSceneResources } from '../../../../r3f/SceneResourcesContext';
import { useNodeReference } from '../../../../resources/reading';
import { useTexture3DState } from '../../../../resources/useTexture3D';
import {
  collisionAabb,
  worldAabbOf,
  type CollisionInstance,
} from '../../../../shaders/particles/collisionInstance';
import { Node3D } from '../../../base/node3d/Component';
import { useCollisionPlacement } from './useCollisionPlacement';
import type { CollisionCull, FieldTexture } from './types';

/** What a collision or attractor node is to the server: its gizmo, its local box and its instance. */
export interface CollisionNodeKind<P extends CollisionCull> {
  readonly aabbOf: (properties: P) => Aabb;
  readonly gizmoOf: (properties: P) => React.ReactNode;
  /** Called as a hook, once a render, by every node of the kind. A kind without a texture leaves it out. */
  readonly useTexture?: (properties: P, transform: Transform3D | null) => THREE.Texture | null;
  readonly instanceOf: (
    properties: P,
    transform: Transform3D,
    texture: THREE.Texture | null
  ) => CollisionInstance<THREE.Texture | null>;
}

const NO_TEXTURE = (): THREE.Texture | null => null;

/** A collision or attractor node: it draws only Godot's gizmo, and acts on every emitter it pairs with. */
export function collisionNode<P extends CollisionCull>(kind: CollisionNodeKind<P>) {
  const useTexture = kind.useTexture ?? NO_TEXTURE;
  function Collision({ properties, transform }: { properties: P; transform: Transform3D | null }) {
    const texture = useTexture(properties, transform);
    const collision = useMemo(() => {
      if (!transform) return null;
      const instance = kind.instanceOf(properties, transform, texture);
      return {
        instance,
        cullMask: properties.cullMask,
        worldAabb: worldAabbOf(transform, collisionAabb(instance)),
      };
    }, [properties, transform, texture]);
    useSceneParticleCollision(collision);
    return null;
  }

  return function CollisionNode({ node, children }: NodeComponentProps) {
    const properties = node.properties as P;
    const ref = useRef<THREE.Group | null>(null);
    const transform = useCollisionPlacement(ref, node);
    const aabb = useMemo(() => kind.aabbOf(properties), [properties]);
    const { particles } = useViewQuality();
    return (
      <Node3D node={node} ref={ref}>
        <NodeAabb aabb={aabb} />
        {particles && <Collision properties={properties} transform={transform} />}
        <PluginGizmo drawnFor="every-node">{kind.gizmoOf(properties)}</PluginGizmo>
        {children}
      </Node3D>
    );
  };
}

/** The Texture3D of a vector field or an SDF. */
export function useFieldTexture({ texture }: FieldTexture): THREE.Texture | null {
  return useTexture3DState(useNodeReference(texture, useSceneResources())).texture;
}
