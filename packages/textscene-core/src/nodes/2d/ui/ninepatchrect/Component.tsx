/**
 * `<NinePatchRect>`, the native painter: a `BufferGeometry` from `ninePatchGeometry.ts`, textured through
 * `useTexture2D` as `texturerect/Component.tsx` does, since a `<ControlQuad>` draws one quad. Positions are
 * Godot px, +Y down, so the mesh sits in a `scale={[1,-1,1]}` group like `<StyleBoxQuad>`. The walker's `tint`
 * applies as-is: no modulate reaches `canvas_item_add_nine_patch` (`nine_patch_rect.cpp:48`, unlike `style_box_texture.cpp:183`).
 */
import { useMemo } from 'react';
import * as THREE from 'three';
import type { NativeControlComponentProps } from '../../../../r3f/controls/ControlComponentRegistry';
import { painterView } from '../../../../r3f/controls/native/solveTree';
import { useControlClipPlanes } from '../../../../r3f/controls/native/controlClipping';
import { canvasMapProps } from '../../../../r3f/canvas2DTextureDecode';
import { canvasItemFilterState, useInheritedTextureSampler } from '../../../../r3f/canvasItemTextureSampler';
import { useNodeReference } from '../../../../resources/reading';
import { useCanvasItemMerge } from '../../../../r3f/components/LitCanvasItemPixels';
import { materialProgramInputs } from '../../../../r3f/materialProgramInputs';
import { useTexture2D } from '../../../../resources/useTexture2D';
import {
  ninePatchGeometry,
  type NinePatchGeometryBuffers,
} from '../../../../r3f/controls/native/ninePatchGeometry';
import { axisStretchModeOf } from '../../../../godot/scene/gui';
import type { NinePatchRectProperties } from './types';
import { useDrawnPixelWindow, useOwnedTextureView } from '../../../../r3f/useTextureView';
import { useDisposeOnRelease } from '../../../../r3f/useDisposeOnRelease';
import { useCanvasColorSpace } from '../../../../r3f/canvasColorSpace';

interface ImageLike {
  width?: number;
  height?: number;
}

function buildGeometry(buffers: NinePatchGeometryBuffers): THREE.BufferGeometry | null {
  if (buffers.positions.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buffers.positions), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(buffers.uvs), 2));
  geometry.setIndex(buffers.indices);
  return geometry;
}

export function NinePatchRect({ solveNode, tint, rect, renderOrder }: NativeControlComponentProps) {
  const props = painterView<NinePatchRectProperties>(solveNode);
  const canvasItemMerge = useCanvasItemMerge();
  const sampler = useInheritedTextureSampler(props.textureFilter, props.textureRepeat);

  // The node's own scope, not the ambient provider's: a NinePatchRect from an instanced sub-scene
  // names ids from that scene.
  const scope = solveNode.resources;
  const { texture: rawTexture } = useTexture2D(useNodeReference(props.texture, scope), undefined, undefined, {
    drawBase: false,
  });

  const draw = useMemo(() => {
    const image = rawTexture?.image as ImageLike | undefined;
    const textureSize = { x: image?.width ?? 0, y: image?.height ?? 0 };
    if (!rawTexture || textureSize.x <= 0 || textureSize.y <= 0) return null;

    const region = props.regionRect;
    // `region_rect != Rect2()` (`renderer_canvas_render_rd.cpp`'s nine-patch batch setup): an all-zero
    // region, the parsed default too, means the whole texture, not a zero-size crop.
    const regionSet =
      region !== undefined && (region.x !== 0 || region.y !== 0 || region.width !== 0 || region.height !== 0);
    const regionOffset = regionSet ? { x: region!.x, y: region!.y } : { x: 0, y: 0 };
    const regionSize = regionSet ? { x: region!.width, y: region!.height } : textureSize;

    const buffers = ninePatchGeometry({
      rectSize: { x: rect.w, y: rect.h },
      textureSize,
      regionOffset,
      regionSize,
      margin: {
        left: props.patchMarginLeft ?? 0,
        top: props.patchMarginTop ?? 0,
        right: props.patchMarginRight ?? 0,
        bottom: props.patchMarginBottom ?? 0,
      },
      axisH: axisStretchModeOf(props.axisStretchHorizontal),
      axisV: axisStretchModeOf(props.axisStretchVertical),
      // `bool draw_center = true` (`nine_patch_rect.h:45`).
      drawCenter: props.drawCenter ?? true,
    });
    return { geometry: buildGeometry(buffers), textureSize };
  }, [
    rawTexture,
    rect.w,
    rect.h,
    props.regionRect,
    props.patchMarginLeft,
    props.patchMarginTop,
    props.patchMarginRight,
    props.patchMarginBottom,
    props.axisStretchHorizontal,
    props.axisStretchVertical,
    props.drawCenter,
  ]);
  const geometry = draw?.geometry ?? null;
  useDisposeOnRelease(geometry);

  // Every UV stays inside the texture or region: TILE and TILE_FIT emit repeated quads, not a wrapping
  // sampler, so a clamp is right whatever the item's `texture_repeat`.
  const canvasSpace = useCanvasColorSpace();
  const drawnTexture = useOwnedTextureView(geometry ? rawTexture : null, {
    colorSpace: canvasSpace.textureColorSpace,
    filter: canvasItemFilterState(sampler.filter),
    wrap: THREE.ClampToEdgeWrapping,
  });

  useDrawnPixelWindow(drawnTexture, draw?.textureSize);
  const clippingPlanes = useControlClipPlanes();

  if (!geometry || !drawnTexture) return null;

  const program = materialProgramInputs({
    props: {
      ...canvasMapProps(drawnTexture, canvasSpace),
      color: tint.color,
      opacity: tint.opacity,
      transparent: true,
      depthWrite: false,
      clippingPlanes: clippingPlanes as THREE.Plane[],
    },
    merge: canvasItemMerge,
  });

  return (
    <group scale={[1, -1, 1]} renderOrder={renderOrder}>
      <mesh renderOrder={renderOrder}>
        <primitive object={geometry} attach="geometry" />
        <meshBasicMaterial key={program.key} {...program.props} />
      </mesh>
    </group>
  );
}
