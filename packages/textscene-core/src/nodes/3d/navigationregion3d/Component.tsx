/**
 * Draws a NavigationRegion3D's NavigationMesh as Godot's editor "Visible
 * Navigation" overlay: green faces and edge lines, unlit, transparent,
 * double-sided and without depth writes. The `showNavigation` viewport toggle
 * gates it. Children render normally inside the Node3D transform.
 */

import { useMemo } from 'react';
import * as THREE from 'three';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { Node3D } from '../../base/node3d/Component';
import { useNodeResource } from '../../../resources/reading';
import { useViewShow } from '../../../r3f/viewShow/ViewShowContext';
import { editorHelperUserData } from '../../../r3f/editorHelpers';
import { NAVIGATION_MESH } from '../../../resources/navigation/navigationmesh';
import {
  buildNavFaceGeometry,
  buildNavEdgeGeometry,
  NAV_EDGES_MATERIAL,
  NAV_OVERLAY_COLOR,
} from '../../../r3f/navigationOverlay';
import { materialProgramInputs } from '../../../r3f/materialProgramInputs';
import type { NavigationRegion3DProperties } from './types';
import { useDisposeOnRelease } from '../../../r3f/useDisposeOnRelease';
import { useKeptProgramsRef } from '../../../r3f/keptPrograms/keptPrograms';

/** Literal-only, so the key is constant and the overlay never remounts. */
const NAV_FACES_MATERIAL = materialProgramInputs({
  props: {
    color: NAV_OVERLAY_COLOR,
    transparent: true,
    opacity: 0.38,
    side: THREE.DoubleSide,
    depthWrite: false,
  },
});

export function NavigationRegion3D({ node, children }: NodeComponentProps) {
  const properties = node.properties as NavigationRegion3DProperties;
  const { navigation: showNavigation } = useViewShow();
  const helperUserData = useMemo(editorHelperUserData, []);

  const navmesh = useNodeResource(properties.navigationMesh, NAVIGATION_MESH).value;

  const overlay = useMemo(() => {
    if (!navmesh) return null;
    // Godot 3D space matches three.js, so the vertices are positions already.
    return {
      faces: buildNavFaceGeometry(navmesh.vertices, navmesh.polygons),
      edges: buildNavEdgeGeometry(navmesh.vertices, navmesh.polygons),
    };
  }, [navmesh]);

  // R3F never disposes geometry passed through the `geometry` or `primitive` attach, and
  // these are built per component, so dispose them on a rebuild or an unmount.
  useDisposeOnRelease(overlay?.faces);
  useDisposeOnRelease(overlay?.edges);
  const keepPrograms = useKeptProgramsRef();

  return (
    <Node3D node={node}>
      {showNavigation && overlay && (
        <group userData={helperUserData}>
          <mesh renderOrder={1}>
            <primitive object={overlay.faces} attach="geometry" />
            <meshBasicMaterial
              ref={keepPrograms}
              key={NAV_FACES_MATERIAL.key}
              {...NAV_FACES_MATERIAL.props}
            />
          </mesh>
          <lineSegments renderOrder={2}>
            <primitive object={overlay.edges} attach="geometry" />
            <lineBasicMaterial
              ref={keepPrograms}
              key={NAV_EDGES_MATERIAL.key}
              {...NAV_EDGES_MATERIAL.props}
            />
          </lineSegments>
        </group>
      )}
      {children}
    </Node3D>
  );
}
