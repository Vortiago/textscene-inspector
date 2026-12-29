import { useMemo, type ReactNode } from 'react';
import type { TscnNode } from '../../parser/types';
import { CanvasMeshBody } from '../canvasMesh/CanvasMeshBody';
import { useCanvasMeshTexture, type CanvasMeshTextureSlot } from '../canvasMesh/useCanvasMeshTexture';
import { useDisposeOnRelease } from '../useDisposeOnRelease';
import type { Node2DProperties } from '../../nodes/base/node2d/types';
import type { ShapePart } from './shapeLayers';
import { shapeSurfaces } from './shapeSurfaces';

const NO_TEXTURE: CanvasMeshTextureSlot = { reference: null };

interface ShapePartsNodeProps {
  node: TscnNode;
  /** Null draws nothing. Keep it stable: a new array builds the geometries again. */
  parts: readonly ShapePart[] | null;
  children?: ReactNode;
}

/**
 * A canvas item that draws shape drawings as its own lit pixels, under its children.
 *
 * @canonical A Node2D that draws shape drawings
 */
export function ShapePartsNode({ node, parts, children }: ShapePartsNodeProps) {
  const properties = node.properties as Node2DProperties;
  const drawn = useMemo(() => (parts ? shapeSurfaces(parts) : null), [parts]);
  useDisposeOnRelease(drawn);
  const texture = useCanvasMeshTexture(properties, NO_TEXTURE);
  return (
    <CanvasMeshBody
      node={node}
      props={properties}
      texture={texture}
      withoutTexture="white"
      surfaces={drawn?.surfaces.length ? drawn.surfaces : null}
    >
      {children}
    </CanvasMeshBody>
  );
}
