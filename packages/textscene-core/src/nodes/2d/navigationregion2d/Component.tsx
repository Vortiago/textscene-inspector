/**
 * Draws a NavigationRegion2D's NavigationPolygon as a translucent debug overlay,
 * as Godot's editor does, behind the `showNavigation` toggle (on by default).
 * Positions are raw Godot 2D pixels: the Node2D wrapper converts from +Y-down.
 */

import { useMemo } from 'react';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { Node2D } from '../../base/node2d/Component';
import { useNodeResource } from '../../../resources/reading';
import { useViewShow } from '../../../r3f/viewShow/ViewShowContext';
import { canvasItemFacing } from '../../../r3f/canvasItemFacing';
import { materialProgramInputs } from '../../../r3f/materialProgramInputs';
import { NAVIGATION_POLYGON } from '../../../resources/navigation/navigationpolygon';
import {
  buildNavFaceGeometry,
  buildNavEdgeGeometry,
  vector2ToPositions,
  NAV_EDGES_MATERIAL,
  NAV_OVERLAY_COLOR,
} from '../../../r3f/navigationOverlay';
import type { NavigationRegion2DProperties } from './types';
import { useDisposeOnRelease } from '../../../r3f/useDisposeOnRelease';
import { useKeptProgramsRef } from '../../../r3f/keptPrograms/keptPrograms';

/** Literal-only, so the key is constant and the overlay never remounts. */
const NAV_FACES_MATERIAL = materialProgramInputs({
  props: { color: NAV_OVERLAY_COLOR, transparent: true, opacity: 0.35, depthWrite: false },
  merge: [canvasItemFacing()],
});

export function NavigationRegion2D({ node, children }: NodeComponentProps) {
  const properties = node.properties as NavigationRegion2DProperties;
  const { navigation: showNavigation } = useViewShow();

  const { value: polygon } = useNodeResource(properties.navigationPolygon, NAVIGATION_POLYGON);

  const overlay = useMemo(() => {
    if (!polygon) return null;
    // Godot 2D vertices are +Y down; the lift to 3D positions negates Y.
    const positions = vector2ToPositions(polygon.vertices);
    return {
      faces: buildNavFaceGeometry(positions, polygon.polygons),
      edges: buildNavEdgeGeometry(positions, polygon.polygons),
    };
  }, [polygon]);

  // R3F does not dispose a geometry passed through `attach`, and these are per
  // component, so dispose them on rebuild and unmount.
  useDisposeOnRelease(overlay?.faces);
  useDisposeOnRelease(overlay?.edges);
  const keepPrograms = useKeptProgramsRef();

  return (
    <Node2D node={node}>
      {showNavigation && overlay && (
        <>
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
        </>
      )}
      {children}
    </Node2D>
  );
}
