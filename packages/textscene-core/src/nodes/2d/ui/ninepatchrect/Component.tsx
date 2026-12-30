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
import {
  useCanvasItemViewSampler,
  useCanvasTextureSampler,
  useInheritedTextureSampler,
} from '../../../../r3f/canvasItemTextureSampler';
import { useNodeReference } from '../../../../resources/reading';
import { useCanvasItemMerge } from '../../../../r3f/components/LitCanvasItemPixels';
import { materialProgramInputs } from '../../../../r3f/materialProgramInputs';
import { imageSize } from '../../../../resources/formats/image/imagePixels';
import { sizeWithArea } from '../../../../resources/textures/textureSize';
import {
  ninePatchRegion,
  useRectTexture,
  useRectTextureView,
} from '../../../../r3f/controls/native/rectTexture';
import { ninePatchMesh } from '../../../../r3f/controls/native/ninePatchMesh';
import { axisStretchModeOf } from '../../../../godot/scene/gui';
import type { NinePatchRectProperties } from './types';
import { useDrawnPixelWindow } from '../../../../r3f/useTextureView';
import { useDisposeOnRelease } from '../../../../r3f/useDisposeOnRelease';
import { useSnaps2DVerticesToPixel } from '../../../../r3f/contexts/PixelSnapContext';
import { useCanvasColorSpace } from '../../../../r3f/canvasColorSpace';

export function NinePatchRect({ solveNode, tint, rect, renderOrder }: NativeControlComponentProps) {
  const props = painterView<NinePatchRectProperties>(solveNode);
  const canvasItemMerge = useCanvasItemMerge();
  const sampler = useInheritedTextureSampler(props.textureFilter, props.textureRepeat);

  // The node's own scope, not the ambient provider's: a NinePatchRect from an instanced sub-scene
  // names ids from that scene.
  const scope = solveNode.resources;
  const binding = useRectTexture(useNodeReference(props.texture, scope));
  const { texture: rawTexture, sheetCell, isUncut, canvas } = binding;

  const snapsVertices = useSnaps2DVerticesToPixel();
  const draw = useMemo(() => {
    const textureSize = sizeWithArea(imageSize(rawTexture?.image));
    if (!textureSize) return null;

    const placed = ninePatchRegion({ x: 0, y: 0, w: rect.w, h: rect.h }, props.regionRect, sheetCell);

    const mesh = ninePatchMesh({
      rectSize: { x: placed.rect.w, y: placed.rect.h },
      textureSize,
      regionOffset: placed.regionOffset,
      regionSize: placed.regionSize,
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
      snapsVertices,
    });
    return mesh && { ...mesh, textureSize, offset: placed.rect };
  }, [
    rawTexture,
    sheetCell,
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
    snapsVertices,
  ]);
  useDisposeOnRelease(draw?.geometry);

  const canvasSpace = useCanvasColorSpace();
  const viewSampler = useCanvasItemViewSampler(useCanvasTextureSampler(sampler, canvas));
  const drawnTexture = useRectTextureView(draw ? binding : null, {
    ...viewSampler,
    wrap: isUncut ? viewSampler.wrap : THREE.ClampToEdgeWrapping,
  });

  useDrawnPixelWindow(drawnTexture, draw?.textureSize);
  const clippingPlanes = useControlClipPlanes();

  if (!draw || !drawnTexture) return null;

  const program = materialProgramInputs({
    props: {
      ...canvasMapProps(drawnTexture, canvasSpace),
      injection: draw.injection,
      color: tint.color,
      opacity: tint.opacity,
      transparent: true,
      depthWrite: false,
      clippingPlanes: clippingPlanes as THREE.Plane[],
    },
    merge: canvasItemMerge,
  });

  return (
    <group position={[draw.offset.x, -draw.offset.y, 0]} scale={[1, -1, 1]} renderOrder={renderOrder}>
      <mesh renderOrder={renderOrder}>
        <primitive object={draw.geometry} attach="geometry" />
        <meshBasicMaterial key={program.key} {...program.props} />
      </mesh>
    </group>
  );
}
