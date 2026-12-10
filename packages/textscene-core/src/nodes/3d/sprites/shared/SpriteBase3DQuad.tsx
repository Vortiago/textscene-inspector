import { useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import { drawnUserData } from '../../../../r3f/instanceUniforms/drawnUserData';
import * as THREE from 'three';
import {
  node3dGroupSpread,
  transformFromNode3DProperties,
  type Vec3Tuple,
} from '../../../../r3f/nodeTransform';
import {
  frameRectPx,
  frameUvWindow,
  spriteWrapMode,
  type SpriteFrameProps,
} from '../../../../r3f/spriteFrame';
import type { ScopedReference } from '../../../../resources/reading';
import { flippedUvWindow, regionUvWindow } from '../../../../r3f/uvWindow';
import { useSpriteBase3DColorAccum } from '../../../../r3f/spriteBase3DColorAccum';
import { useTexture2D } from '../../../../resources/useTexture2D';
import type { SpriteBase3DProperties } from './types';
import type { GeometryInstance3DProperties } from '../../geometryinstance3d/types';
import { MissingResourcePlaceholder } from '../../../../r3f/components/MissingResourcePlaceholder';
import { useOwnMaterialPose } from '../../../../r3f/hooks/useOwnMaterialPose';
import { FrameAabb, FramePoint } from '../../../../r3f/components/NodeAabb';
import { useGeometryInstance, useInstanceDraw } from '../../../../r3f/visibilityRange/geometryInstance';
import { InstancePasses } from '../../../../r3f/materials/InstancePasses';
import { BaseMaterialSlot } from '../../../../r3f/materials/BaseMaterialSlot';
import type { BaseMaterialProperties } from '../../../../resources/materials/material/types';
import {
  materialFor2dProperties,
  spriteTransparency,
} from '../../../../godot/rendering/materials/materialFor2d';
import { BillboardMode } from '../../../../godot/rendering/materials/billboardMode';
import { authoredPlacement, boxPlacement, UNPLACED } from '../../../../r3f/visibilityRange/placements';
import {
  spriteQuadAabb,
  spriteQuadGeometry,
  spriteQuadPart,
  spriteQuadRect,
  writeSpriteQuadColour,
  writeSpriteQuadUvs,
} from './quad';
import type { Aabb } from '../../../../godot/math/aabb';
import { rect2Intersection } from '../../../../godot/math/rect2';
import { useDisposeOnRelease } from '../../../../r3f/useDisposeOnRelease';

interface SpriteBase3DQuadProps {
  name: string;
  properties: GeometryInstance3DProperties & SpriteBase3DProperties;
  textureReference: ScopedReference | null;
  frameProps: SpriteFrameProps;
  framing: 'authored' | 'posed';
  /** Null while SpriteFrames loads. */
  emptyFrameAabb?: Aabb | null;
  retainsGeometryBase?: boolean;
  children?: ReactNode;
}

/** @canonical Draw the quad of a SpriteBase3D, sprite_3d.cpp:88 */
export function SpriteBase3DQuad({
  name,
  properties,
  textureReference,
  frameProps,
  framing,
  emptyFrameAabb,
  retainsGeometryBase,
  children,
}: SpriteBase3DQuadProps) {
  const spriteRef = useRef<THREE.Object3D | null>(null);
  const usesAuthoredFrameBounds = framing === 'authored';
  const transform = useMemo(() => transformFromNode3DProperties(properties), [properties]);

  const { override, shadow, instanceUniforms } = useInstanceDraw();

  // ViewportTexture needs the decoding view for the source_color sampler, sprite_3d.cpp:306.
  const {
    texture: sourceTexture,
    size: reportedSize,
    missing: textureMissing,
    referenceMissing,
    atlasCell,
  } = useTexture2D(textureReference, 'decoding');
  const texturePending = textureReference !== null && !sourceTexture && !textureMissing;

  // A margin is outside the drawn quad, atlas_texture.cpp:193-219.
  const { frame, drawn } = useMemo(() => {
    const frame = frameRectPx(reportedSize, frameProps);
    return { frame, drawn: atlasCell ? rect2Intersection(frame, atlasCell.region) : frame };
  }, [reportedSize, frameProps, atlasCell]);
  const drawsNothing = drawn.w === 0 || drawn.h === 0;
  // The quad carries the sheet UVs for its own material and any instance materials, sprite_3d.cpp:136-150.
  const sampledTexture = drawsNothing ? null : (atlasCell?.sheet ?? sourceTexture);
  const drawnWindow = useMemo(() => {
    if (!atlasCell) return frameUvWindow(sourceTexture ?? undefined, frameProps);
    const { cell, sheetSize } = atlasCell;
    return regionUvWindow(
      { ...drawn, x: cell.x + drawn.x, y: cell.y + drawn.y },
      { x: sheetSize.width, y: sheetSize.height }
    );
  }, [sourceTexture, frameProps, atlasCell, drawn]);

  const wrap = spriteWrapMode(drawnWindow);
  const frameWindow = useMemo(
    () => flippedUvWindow(drawnWindow, properties.flip_h, properties.flip_v),
    [drawnWindow, properties.flip_h, properties.flip_v]
  );

  const rect = useMemo(() => {
    const size = { width: frame.w * properties.pixel_size, height: frame.h * properties.pixel_size };
    return spriteQuadPart(spriteQuadRect(size, properties), frame, drawn, properties.pixel_size);
  }, [frame, drawn, properties]);
  const spriteMaterial = useSpriteMaterial(properties, textureReference, wrap === 'repeat');
  const { transform: authoredTransform, axis, billboard } = properties;
  const aabb = useMemo(() => {
    if (texturePending) return null;
    return sourceTexture && (!drawsNothing || !usesAuthoredFrameBounds)
      ? spriteQuadAabb(rect, axis, billboard)
      : (emptyFrameAabb ?? null);
  }, [
    texturePending,
    sourceTexture,
    drawsNothing,
    usesAuthoredFrameBounds,
    emptyFrameAabb,
    rect,
    axis,
    billboard,
  ]);
  const placement = useMemo(() => {
    if (aabb) return authoredPlacement(spriteRef, authoredTransform, aabb);
    return usesAuthoredFrameBounds ? boxPlacement(spriteRef, null) : UNPLACED;
  }, [aabb, authoredTransform, usesAuthoredFrameBounds]);
  // A missing frame texture clears the geometry base, sprite_3d.cpp:1040-1043.
  useGeometryInstance(placement, retainsGeometryBase && !referenceMissing);

  const accum = useSpriteBase3DColorAccum(properties.modulate);

  const hasDrawableQuad = sampledTexture !== null && !drawsNothing;
  const geometry = useMemo(
    () => (hasDrawableQuad ? spriteQuadGeometry(rect, properties.axis) : null),
    [hasDrawableQuad, rect, properties.axis]
  );
  // R3F leaves disposal of primitives to the caller.
  useDisposeOnRelease(geometry);
  // Set UVs and colour before the first draw.
  useLayoutEffect(() => {
    if (geometry) writeSpriteQuadUvs(geometry, frameWindow);
  }, [geometry, frameWindow]);
  useLayoutEffect(() => {
    if (geometry) writeSpriteQuadColour(geometry, accum);
  }, [geometry, accum]);

  // Billboard, fixed size and the quad's cull apply only to the sprite's own draws.
  const frameBounds = usesAuthoredFrameBounds && aabb ? <FrameAabb aabb={aabb} /> : null;
  const drawnFrameBounds = geometry && !textureMissing ? frameBounds : null;
  const subtree =
    children === undefined && !drawnFrameBounds ? null : (
      <group {...node3dGroupSpread(transform)}>
        {drawnFrameBounds}
        {children}
      </group>
    );

  if (textureMissing) {
    return (
      <>
        {usesAuthoredFrameBounds && (
          <group ref={spriteRef} {...node3dGroupSpread(transform)}>
            {frameBounds}
          </group>
        )}
        <MissingResourcePlaceholder
          shape="plane"
          name={name}
          position={transform.position}
          rotation={transform.rotation}
          scale={transform.scale}
        />
        {subtree}
      </>
    );
  }

  if (!geometry) {
    return (
      <>
        <group ref={spriteRef} name={name} {...node3dGroupSpread(transform)}>
          {!usesAuthoredFrameBounds && (
            <SpriteMaterialPose
              objectRef={spriteRef}
              properties={properties}
              authoredScale={transform.scale}
            />
          )}
          {usesAuthoredFrameBounds ? frameBounds : <FramePoint />}
        </group>
        {subtree}
      </>
    );
  }

  return (
    <>
      <mesh
        ref={spriteRef}
        name={name}
        {...node3dGroupSpread(transform)}
        // The priority belongs to the sprite's material, sprite_3d.cpp:311.
        renderOrder={override ? 0 : properties.render_priority}
        castShadow={shadow.castShadow}
        receiveShadow
        onBeforeRender={shadow.onBeforeRender}
        onAfterRender={shadow.onAfterRender}
        onBeforeShadow={shadow.onBeforeShadow}
        onAfterShadow={shadow.onAfterShadow}
        userData={{
          ...drawnUserData(properties.layers, instanceUniforms),
          ...(usesAuthoredFrameBounds && { tscnFrameExcluded: true }),
        }}
      >
        <primitive object={geometry} attach="geometry" />
        <InstancePasses meshRef={spriteRef} ownMaterial={<BaseMaterialSlot material={spriteMaterial} />} />
      </mesh>
      {subtree}
    </>
  );
}

interface SpriteMaterialPoseProps {
  objectRef: RefObject<THREE.Object3D | null>;
  properties: Pick<SpriteBase3DProperties, 'billboard' | 'fixed_size'>;
  authoredScale: Vec3Tuple;
  ownMaterial?: ReactNode;
}

function SpriteMaterialPose({ objectRef, properties, authoredScale, ownMaterial }: SpriteMaterialPoseProps) {
  const posedRef = useOwnMaterialPose(objectRef, properties, authoredScale);
  return ownMaterial ? (
    <InstancePasses meshRef={objectRef} posedRef={posedRef} ownMaterial={ownMaterial} />
  ) : null;
}

const NO_TEXTURE: Readonly<Record<string, ScopedReference>> = {};

/** The material `_draw` sets on the quad: `get_material_for_2d`'s shader and the sprite's parameters. */
function useSpriteMaterial(
  properties: SpriteBase3DProperties,
  texture: ScopedReference | null,
  textureRepeat: boolean
): BaseMaterialProperties {
  return useMemo(
    () => ({
      materialClass: 'StandardMaterial3D',
      address: null,
      properties: {
        ...materialFor2dProperties({
          shaded: properties.shaded,
          transparency: spriteTransparency(properties.alpha_cut, properties.transparent),
          doubleSided: properties.double_sided !== false,
          billboard: properties.billboard === BillboardMode.BILLBOARD_ENABLED,
          billboardY: properties.billboard === BillboardMode.BILLBOARD_FIXED_Y,
          msdf: false,
          noDepth: properties.no_depth_test,
          fixedSize: properties.fixed_size,
          filter: properties.texture_filter,
          alphaAntialiasing: properties.alpha_antialiasing_mode,
          textureRepeat,
        }),
        alpha_scissor_threshold: String(properties.alpha_scissor_threshold),
        alpha_hash_scale: String(properties.alpha_hash_scale),
        alpha_antialiasing_edge: String(properties.alpha_antialiasing_edge),
      },
      resources: texture ? { albedo_texture: texture } : NO_TEXTURE,
    }),
    [properties, texture, textureRepeat]
  );
}
