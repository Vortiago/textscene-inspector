/**
 * `<TextureProgressBar>`: the native (WebGL canvas) painter, drawing under, progress and over in
 * that order (`texture_progress_bar.cpp:439-482`). A layer is a full-texture quad, a cropped quad
 * (`linearFill.ts`), or a `<TexturedFillMesh>` of a nine-patch grid or a radial fan. The walker owns
 * visibility, children and transform.
 */

import { useMemo } from 'react';
import * as THREE from 'three';
import { CanvasItemGroup } from '../../../../r3f/components/CanvasItemGroup';
import type { NativeControlComponentProps } from '../../../../r3f/controls/ControlComponentRegistry';
import { controlLayoutOrder, painterView } from '../../../../r3f/controls/native/solveTree';
import { ControlQuad } from '../../../../r3f/controls/native/controlQuad';
import { multiplyModulate, WHITE_MODULATE, useItemLinearColor } from '../../../../r3f/canvasItemModulate';
import { useCanvas2DTexture } from '../../../../r3f/canvas2DTextureDecode';
import {
  useInheritedTextureSampler,
  type CanvasItemTextureSampler,
} from '../../../../r3f/canvasItemTextureSampler';
import { useNodeReference, type ScopedReference } from '../../../../resources/reading';
import { useTexture2D } from '../../../../resources/useTexture2D';
import { useDrawnPixelWindow, useOwnedTextureView } from '../../../../r3f/useTextureView';
import { regionUvWindow } from '../../../../r3f/uvWindow';
import { rangeRatio } from '../shared/range';
import { ninePatchGeometry } from '../../../../r3f/controls/native/ninePatchGeometry';
import { PositionedIcon } from '../../../../r3f/controls/native/PositionedIcon';
import { drawNinePatchStretched, type NinePatchMargin } from './ninePatchProgress';
import { linearProgressDraw } from './linearFill';
import {
  radialFillGeometry,
  radialFillValue,
  radialRelativeCenter,
  clampRadialFillDegrees,
  normalizeRadialInitialAngle,
} from './radialFill';
import { normalizeTextureProgressBarFillMode } from './nativeSolver';
import { TexturedFillMesh } from './TexturedFillMesh';
import type { TextureProgressBarProperties } from './types';
import type { Vector2 } from '../../../../godot/math/vector';
import { imageSize, type ImageSize } from '../../../../resources/formats/image/imagePixels';
import { sizeWithArea } from '../../../../resources/textures/textureSize';
import { AxisStretchMode, TextureProgressBarFillMode } from '../../../../godot/scene/gui';
import { useCanvasColorSpace } from '../../../../r3f/canvasColorSpace';
import { useByValue } from '../../../../r3f/hooks/useByValue';
import { sameData } from '../../../../utils/sameData';
import { useStableVector2 } from '../../../../r3f/hooks/useStableVector2';

const ZERO: Vector2 = { x: 0, y: 0 };

/** The size a nine-patch layer cuts its margins from: the sampled image's. */
function sampledSize(texture: THREE.Texture | null): Vector2 | null {
  return sizeWithArea(imageSize(texture?.image));
}

/** A layer's size: the sampled image's for a nine patch, else the size Godot reports. */
function useLayerSize(
  { texture, size }: { texture: THREE.Texture | null; size: ImageSize | undefined },
  ninePatchStretch: boolean
): Vector2 | null {
  return useMemo(
    () => (!texture ? null : ninePatchStretch ? sampledSize(texture) : sizeWithArea(size)),
    [texture, size, ninePatchStretch]
  );
}

/** One decoded, sampler-configured texture: `TextureRect`'s load path, once per slot. */
function useLayerTexture(
  reference: ScopedReference,
  sampler: CanvasItemTextureSampler,
  redraw: unknown
): { texture: THREE.Texture | null; size: ImageSize | undefined } {
  const { texture: raw, size } = useTexture2D(reference, undefined, redraw, { drawBase: false });
  return { texture: useCanvas2DTexture(raw, sampler), size };
}

/** `Texture2D::get_rect_region`'s cropped clone: identity except the UV window (`linearFill.ts`). */
function useCroppedTexture(
  texture: THREE.Texture | null,
  region: { x: number; y: number; w: number; h: number } | undefined,
  textureSize: Vector2 | null
): THREE.Texture | null {
  const { textureColorSpace } = useCanvasColorSpace();
  const view = useOwnedTextureView(
    texture,
    region &&
      textureSize && {
        colorSpace: textureColorSpace,
        wrap: THREE.ClampToEdgeWrapping,
        window: regionUvWindow(region, textureSize),
      }
  );
  useDrawnPixelWindow(view, textureSize);
  return view;
}

export function TextureProgressBar({ solveNode, tint, rect, renderOrder }: NativeControlComponentProps) {
  const props = painterView<TextureProgressBarProperties>(solveNode);
  const sampler = useInheritedTextureSampler(props.textureFilter, props.textureRepeat);

  const scope = solveNode.resources;
  const ratio = rangeRatio(props, controlLayoutOrder(solveNode));
  const redraw = useByValue(
    [
      ratio,
      rect.w,
      rect.h,
      props.fillMode,
      props.ninePatchStretch,
      props.textureProgressOffset,
      props.stretchMarginLeft,
      props.stretchMarginTop,
      props.stretchMarginRight,
      props.stretchMarginBottom,
      props.radialCenterOffset,
      props.radialFillDegrees,
      props.radialInitialAngle,
    ],
    sameData
  );
  const under = useLayerTexture(useNodeReference(props.textureUnder, scope), sampler, redraw);
  const progress = useLayerTexture(useNodeReference(props.textureProgress, scope), sampler, redraw);
  const over = useLayerTexture(useNodeReference(props.textureOver, scope), sampler, redraw);
  const underTexture = under.texture;
  const progressTexture = progress.texture;
  const overTexture = over.texture;

  // Memoised, so the geometry and crop memos that read a size rebuild only when its texture changes.
  const ninePatchStretch = props.ninePatchStretch === true;
  // An unset ViewportTexture reports size 0 yet samples the placeholder, which a nine patch stretches.
  const underSize = useLayerSize(under, ninePatchStretch);
  const progressSize = useLayerSize(progress, ninePatchStretch);
  const overSize = useLayerSize(over, ninePatchStretch);

  const stretchMarginLeft = props.stretchMarginLeft ?? 0;
  const stretchMarginTop = props.stretchMarginTop ?? 0;
  const stretchMarginRight = props.stretchMarginRight ?? 0;
  const stretchMarginBottom = props.stretchMarginBottom ?? 0;
  const stretchMargin: NinePatchMargin = useMemo(
    () => ({
      left: stretchMarginLeft,
      top: stretchMarginTop,
      right: stretchMarginRight,
      bottom: stretchMarginBottom,
    }),
    [stretchMarginLeft, stretchMarginTop, stretchMarginRight, stretchMarginBottom]
  );
  const controlSize = useStableVector2({ x: rect.w, y: rect.h });

  // `tint_under`/`tint_progress`/`tint_over` (raw sRGB) multiply into `tint.own` before the one
  // sRGB-to-linear conversion, as Button's icon does (`buttonBase.ts`).
  const underColorSrgb = useMemo(
    () => multiplyModulate(props.tintUnder ?? WHITE_MODULATE, tint.own),
    [props.tintUnder, tint.own]
  );
  const progressColorSrgb = useMemo(
    () => multiplyModulate(props.tintProgress ?? WHITE_MODULATE, tint.own),
    [props.tintProgress, tint.own]
  );
  const overColorSrgb = useMemo(
    () => multiplyModulate(props.tintOver ?? WHITE_MODULATE, tint.own),
    [props.tintOver, tint.own]
  );
  const underColor = useItemLinearColor(underColorSrgb);
  const progressColor = useItemLinearColor(progressColorSrgb);
  const overColor = useItemLinearColor(overColorSrgb);

  const fillMode = normalizeTextureProgressBarFillMode(props.fillMode);
  const isRadialMode =
    fillMode === TextureProgressBarFillMode.CLOCKWISE ||
    fillMode === TextureProgressBarFillMode.COUNTER_CLOCKWISE ||
    fillMode === TextureProgressBarFillMode.CLOCKWISE_AND_COUNTER_CLOCKWISE;
  useDrawnPixelWindow(underTexture, ninePatchStretch ? underSize : null);
  useDrawnPixelWindow(progressTexture, ninePatchStretch && !isRadialMode ? progressSize : null);
  useDrawnPixelWindow(overTexture, ninePatchStretch ? overSize : null);
  const progressOffsetX = props.textureProgressOffset?.x ?? 0;
  const progressOffsetY = props.textureProgressOffset?.y ?? 0;
  // Memoised on the numbers: a reparse makes a new offset object, which would crop and upload again.
  const progressOffset: Vector2 = useMemo(
    () => ({ x: progressOffsetX, y: progressOffsetY }),
    [progressOffsetX, progressOffsetY]
  );

  const underNinePatch = useMemo(() => {
    if (!underTexture || !underSize || !ninePatchStretch) return null;
    const draw = drawNinePatchStretched(underSize, stretchMargin, fillMode, 1.0, controlSize, null);
    return {
      draw,
      geometry: ninePatchGeometry({
        rectSize: draw.dstSize,
        textureSize: underSize,
        regionOffset: draw.srcOffset,
        regionSize: draw.srcSize,
        margin: draw.margin,
        axisH: AxisStretchMode.STRETCH,
        axisV: AxisStretchMode.STRETCH,
        drawCenter: true,
      }),
    };
  }, [underTexture, underSize, ninePatchStretch, stretchMargin, fillMode, controlSize]);

  const overNinePatch = useMemo(() => {
    if (!overTexture || !overSize || !ninePatchStretch) return null;
    const draw = drawNinePatchStretched(overSize, stretchMargin, fillMode, 1.0, controlSize, null);
    return {
      draw,
      geometry: ninePatchGeometry({
        rectSize: draw.dstSize,
        textureSize: overSize,
        regionOffset: draw.srcOffset,
        regionSize: draw.srcSize,
        margin: draw.margin,
        axisH: AxisStretchMode.STRETCH,
        axisV: AxisStretchMode.STRETCH,
        drawCenter: true,
      }),
    };
  }, [overTexture, overSize, ninePatchStretch, stretchMargin, fillMode, controlSize]);

  const progressNinePatch = useMemo(() => {
    if (!progressTexture || !progressSize || !ninePatchStretch || isRadialMode) return null;
    const draw = drawNinePatchStretched(
      progressSize,
      stretchMargin,
      fillMode,
      ratio,
      controlSize,
      progressOffset
    );
    return {
      draw,
      geometry: ninePatchGeometry({
        rectSize: draw.dstSize,
        textureSize: progressSize,
        regionOffset: draw.srcOffset,
        regionSize: draw.srcSize,
        margin: draw.margin,
        axisH: AxisStretchMode.STRETCH,
        axisV: AxisStretchMode.STRETCH,
        drawCenter: true,
      }),
    };
  }, [
    progressTexture,
    progressSize,
    ninePatchStretch,
    isRadialMode,
    stretchMargin,
    fillMode,
    ratio,
    controlSize,
    progressOffset,
  ]);

  // Radial: `s = get_size()` under nine_patch_stretch (`:459-461`), else the texture's own size.
  const radialSize = ninePatchStretch ? controlSize : progressSize;
  const radialCenter = useMemo(
    () => (progressSize ? radialRelativeCenter(progressSize, props.radialCenterOffset ?? ZERO) : ZERO),
    [progressSize, props.radialCenterOffset]
  );
  const radialFillDegrees = clampRadialFillDegrees(props.radialFillDegrees);
  const radialInitialAngle = normalizeRadialInitialAngle(props.radialInitialAngle);
  const radialVal = isRadialMode && progressSize ? radialFillValue(ratio, radialFillDegrees) : null;
  const radialGeometry = useMemo(() => {
    if (radialVal === null || radialVal <= 0 || radialVal >= 1 || !radialSize) return null;
    return radialFillGeometry(fillMode, radialVal, radialInitialAngle, radialCenter, radialSize, ZERO);
  }, [radialVal, radialSize, fillMode, radialInitialAngle, radialCenter]);

  const progressLinear = useMemo(() => {
    if (!progressTexture || !progressSize || ninePatchStretch || isRadialMode) return null;
    return linearProgressDraw(fillMode, ratio, progressSize, progressOffset);
  }, [progressTexture, progressSize, ninePatchStretch, isRadialMode, fillMode, ratio, progressOffset]);
  const progressCropped = useCroppedTexture(progressTexture, progressLinear?.region, progressSize);

  return (
    <>
      {underTexture && underSize && !ninePatchStretch && (
        <ControlQuad
          renderOrder={renderOrder}
          width={underSize.x}
          height={underSize.y}
          color={underColor}
          opacity={underColorSrgb.a}
          map={underTexture}
        />
      )}
      {underNinePatch && (
        <CanvasItemGroup position={[underNinePatch.draw.dstOffset.x, -underNinePatch.draw.dstOffset.y, 0]}>
          <TexturedFillMesh
            geometry={underNinePatch.geometry}
            texture={underTexture!}
            color={underColor}
            opacity={underColorSrgb.a}
            renderOrder={renderOrder}
          />
        </CanvasItemGroup>
      )}

      {progressNinePatch && (
        <CanvasItemGroup
          position={[progressNinePatch.draw.dstOffset.x, -progressNinePatch.draw.dstOffset.y, 0]}
        >
          <TexturedFillMesh
            geometry={progressNinePatch.geometry}
            texture={progressTexture!}
            color={progressColor}
            opacity={progressColorSrgb.a}
            renderOrder={renderOrder}
          />
        </CanvasItemGroup>
      )}
      {isRadialMode && radialVal !== null && radialVal >= 1 && progressTexture && radialSize && (
        <PositionedIcon
          rect={{ x: progressOffset.x, y: progressOffset.y, w: radialSize.x, h: radialSize.y }}
          texture={progressTexture}
          color={progressColor}
          opacity={progressColorSrgb.a}
          renderOrder={renderOrder}
          canvasKey={renderOrder}
        />
      )}
      {radialGeometry && progressTexture && (
        <CanvasItemGroup position={[progressOffset.x, -progressOffset.y, 0]}>
          <TexturedFillMesh
            geometry={radialGeometry}
            texture={progressTexture}
            color={progressColor}
            opacity={progressColorSrgb.a}
            renderOrder={renderOrder}
          />
        </CanvasItemGroup>
      )}
      {progressLinear && progressCropped && (
        <PositionedIcon
          rect={{
            x: progressLinear.offset.x,
            y: progressLinear.offset.y,
            w: progressLinear.size.x,
            h: progressLinear.size.y,
          }}
          texture={progressCropped}
          color={progressColor}
          opacity={progressColorSrgb.a}
          renderOrder={renderOrder}
          canvasKey={renderOrder}
        />
      )}

      {overTexture && overSize && !ninePatchStretch && (
        <ControlQuad
          renderOrder={renderOrder}
          width={overSize.x}
          height={overSize.y}
          color={overColor}
          opacity={overColorSrgb.a}
          map={overTexture}
        />
      )}
      {overNinePatch && (
        <CanvasItemGroup position={[overNinePatch.draw.dstOffset.x, -overNinePatch.draw.dstOffset.y, 0]}>
          <TexturedFillMesh
            geometry={overNinePatch.geometry}
            texture={overTexture!}
            color={overColor}
            opacity={overColorSrgb.a}
            renderOrder={renderOrder}
          />
        </CanvasItemGroup>
      )}
    </>
  );
}
