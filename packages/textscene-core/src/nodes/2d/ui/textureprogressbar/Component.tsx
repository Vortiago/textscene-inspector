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
import { multiplyModulate, WHITE_MODULATE, useItemLinearColor } from '../../../../r3f/canvasItemModulate';
import {
  useCanvasItemViewSampler,
  useCanvasTextureSampler,
  useInheritedTextureSampler,
  type CanvasItemTextureSampler,
} from '../../../../r3f/canvasItemTextureSampler';
import { referenceKey, useNodeReference, type ScopedReference } from '../../../../resources/reading';
import { drawOnSheet, useRectTexture, useRectTextureView } from '../../../../r3f/controls/native/rectTexture';
import { retainedImageSize, useDrawnPixelWindow } from '../../../../r3f/useTextureView';
import { hasChangingBacking } from '../../../../shaders/uniforms/changingBacking';
import { fractionOfAtlas } from '../../../../r3f/textureAtlas/atlasFraction';
import { atlasTextureSize } from '../../../../resources/textures/atlastexture/decode';
import { canvasRegionUvWindow, FULL_UV_WINDOW, regionUvWindow } from '../../../../r3f/uvWindow';
import { useUvWindow } from '../../../../r3f/useUvWindow';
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
import { imageSize } from '../../../../resources/formats/image/imagePixels';
import type { Rect2 } from '../../../../godot/math/rect2';
import { sizeWithArea } from '../../../../resources/textures/textureSize';
import { AxisStretchMode, TextureProgressBarFillMode } from '../../../../godot/scene/gui';
import { useCanvasColorSpace } from '../../../../r3f/canvasColorSpace';
import { useByValue } from '../../../../r3f/hooks/useByValue';
import { sameData } from '../../../../utils/sameData';
import { useStableVector2 } from '../../../../r3f/hooks/useStableVector2';

const ZERO: Vector2 = { x: 0, y: 0 };

function useLayerTexture(
  reference: ScopedReference,
  sampler: CanvasItemTextureSampler,
  redraw: unknown,
  mode: 'image' | 'progress' | 'patch' | 'polygon' | 'linear'
) {
  const drawPolygon = mode === 'polygon';
  const binding = useRectTexture(reference, { redraw, drawPolygon });
  const { size: reported, sheetCell, isPlaceholder, canvas, polygonAtlas, polygonSheetSize } = binding;
  // A retained crop cannot stand in for its sheet while the sheet uploads, or vice versa.
  const owner = binding.textureOwner;
  const cropped = !!binding.atlasCell && !isPlaceholder;
  const textureOwner = useMemo(() => (cropped ? { owner } : owner), [cropped, owner]);
  const view = useCanvasItemViewSampler(useCanvasTextureSampler(sampler, canvas));
  // atlas_texture.cpp:158-164
  const icon = mode === 'image' && sheetCell ? sheetCell.region : undefined;
  const window = useMemo(() => {
    if (!sheetCell || !icon) return null;
    const { cell, sheetSize } = sheetCell;
    return regionUvWindow(
      { ...icon, x: icon.x + cell.x, y: icon.y + cell.y },
      { x: sheetSize.width, y: sheetSize.height }
    );
  }, [sheetCell, icon]);
  const source = binding.texture;
  // A static crop writes its own UVs, so request the final sampler before the upload.
  const direct = source && !source.isRenderTargetTexture && !hasChangingBacking(source);
  const clamped = mode === 'linear' && direct && !isPlaceholder;
  const texture = useRectTextureView(
    { texture: source, textureOwner },
    clamped ? { ...view, wrap: THREE.ClampToEdgeWrapping } : window ? { ...view, window } : view
  );
  return useMemo(() => {
    const image = imageSize(texture?.image);
    const sampled = sizeWithArea(image);
    const held = retainedImageSize(source, texture);
    const natural =
      polygonAtlas && held ? (atlasTextureSize(polygonAtlas, held) ?? undefined) : (held ?? reported);
    const size = mode === 'patch' && !isPlaceholder ? sampled : texture && sizeWithArea(natural);
    const polygonRegion =
      polygonAtlas && polygonSheetSize && fractionOfAtlas(polygonAtlas.region, held ?? polygonSheetSize);
    // A stretched draw takes a source without an area too, texture_progress_bar.cpp:424,479-487.
    const isEmptySource = mode === 'patch' && texture && natural && !sizeWithArea(natural);
    const sourceSize = isEmptySource ? { x: natural.width, y: natural.height } : size;
    return {
      texture,
      textureOwner,
      direct,
      size,
      sourceSize,
      polygonRegion,
      textureSize: isPlaceholder ? sampled : size,
      sheetCell,
      icon,
      isPlaceholder,
    };
  }, [
    source,
    texture,
    textureOwner,
    direct,
    reported,
    mode,
    isPlaceholder,
    sheetCell,
    icon,
    polygonAtlas,
    polygonSheetSize,
  ]);
}

type Layer = ReturnType<typeof useLayerTexture>;

function isSameTexture(a: ScopedReference | null, b: ScopedReference | null): boolean {
  return !!a && !!b && referenceKey(a) === referenceKey(b);
}

// texture_progress_bar.cpp:258-263,418-425
function useNinePatch(
  layer: Layer,
  enabled: boolean,
  margin: NinePatchMargin,
  fillMode: number,
  ratio: number,
  controlSize: Vector2,
  offset: Vector2 | null
) {
  return useMemo(() => {
    const { textureSize, sourceSize, sheetCell } = layer;
    if (!enabled || !textureSize || !sourceSize) return null;
    const draw = drawNinePatchStretched(sourceSize, margin, fillMode, ratio, controlSize, offset);
    const placed =
      sheetCell &&
      drawOnSheet(
        {
          offset: draw.dstOffset,
          size: draw.dstSize,
          region: { ...draw.srcOffset, w: draw.srcSize.x, h: draw.srcSize.y },
        },
        sheetCell
      );
    return {
      offset: placed?.offset ?? draw.dstOffset,
      geometry: ninePatchGeometry({
        rectSize: placed?.size ?? draw.dstSize,
        textureSize,
        regionOffset: placed?.region ?? draw.srcOffset,
        regionSize: placed ? { x: placed.region.w, y: placed.region.h } : draw.srcSize,
        margin: draw.margin,
        axisH: AxisStretchMode.STRETCH,
        axisV: AxisStretchMode.STRETCH,
        drawCenter: true,
      }),
    };
  }, [layer, enabled, margin, fillMode, ratio, controlSize, offset]);
}

function useCroppedTexture(layer: Layer, region: Rect2 | undefined): THREE.Texture | null {
  const { texture, textureSize, direct } = layer;
  const { textureColorSpace } = useCanvasColorSpace();
  const window = region && textureSize && canvasRegionUvWindow(region, textureSize);
  useUvWindow(direct ? texture : null, window ?? FULL_UV_WINDOW);
  const view = useRectTextureView(
    direct ? null : layer,
    window && {
      colorSpace: textureColorSpace,
      wrap: THREE.ClampToEdgeWrapping,
      window,
    }
  );
  useDrawnPixelWindow(view, textureSize);
  return direct ? texture : view;
}

function ImageLayer({
  layer,
  color,
  opacity,
  renderOrder,
}: {
  layer: Layer;
  color: THREE.Color;
  opacity: number;
  renderOrder: number;
}) {
  const { texture, size, icon } = layer;
  const rect = icon ?? (size && { x: 0, y: 0, w: size.x, h: size.y });
  if (!rect) return null;
  return (
    <PositionedIcon
      rect={rect}
      texture={texture}
      clipUv={icon && layer.sheetCell?.filterClip}
      color={color}
      opacity={opacity}
      renderOrder={renderOrder}
    />
  );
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
  const ninePatchStretch = props.ninePatchStretch === true;
  const fillMode = normalizeTextureProgressBarFillMode(props.fillMode);
  const isRadialMode =
    fillMode === TextureProgressBarFillMode.CLOCKWISE ||
    fillMode === TextureProgressBarFillMode.COUNTER_CLOCKWISE ||
    fillMode === TextureProgressBarFillMode.CLOCKWISE_AND_COUNTER_CLOCKWISE;
  const radialVal = isRadialMode
    ? radialFillValue(ratio, clampRadialFillDegrees(props.radialFillDegrees))
    : null;
  const drawPolygon = radialVal !== null && radialVal > 0 && radialVal < 1;
  const imageMode = ninePatchStretch ? 'patch' : 'image';
  const underReference = useNodeReference(props.textureUnder, scope);
  const progressReference = useNodeReference(props.textureProgress, scope);
  const overReference = useNodeReference(props.textureOver, scope);
  const under = useLayerTexture(underReference, sampler, redraw, imageMode);
  const progress = useLayerTexture(
    progressReference,
    sampler,
    redraw,
    drawPolygon ? 'polygon' : ninePatchStretch ? 'patch' : isRadialMode ? 'progress' : 'linear'
  );
  const over = useLayerTexture(overReference, sampler, redraw, imageMode);
  const { texture: progressTexture, size: progressSize, sourceSize } = progress;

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

  useDrawnPixelWindow(under.texture, ninePatchStretch ? under.size : null);
  useDrawnPixelWindow(progressTexture, ninePatchStretch && !isRadialMode ? progressSize : null);
  useDrawnPixelWindow(over.texture, ninePatchStretch ? over.size : null);
  const progressOffsetX = props.textureProgressOffset?.x ?? 0;
  const progressOffsetY = props.textureProgressOffset?.y ?? 0;
  // Memoised on the numbers: a reparse makes a new offset object, which would crop and upload again.
  const progressOffset: Vector2 = useMemo(
    () => ({ x: progressOffsetX, y: progressOffsetY }),
    [progressOffsetX, progressOffsetY]
  );

  const underNinePatch = useNinePatch(
    under,
    ninePatchStretch,
    stretchMargin,
    fillMode,
    1,
    controlSize,
    isSameTexture(underReference, progressReference) ? progressOffset : null
  );
  const overNinePatch = useNinePatch(
    over,
    ninePatchStretch,
    stretchMargin,
    fillMode,
    1,
    controlSize,
    isSameTexture(overReference, progressReference) ? progressOffset : null
  );
  const progressNinePatch = useNinePatch(
    progress,
    ninePatchStretch && !isRadialMode,
    stretchMargin,
    fillMode,
    ratio,
    controlSize,
    progressOffset
  );

  // Radial: `s = get_size()` under nine_patch_stretch (`:459-461`), else the texture's own size.
  const radialSize = ninePatchStretch ? controlSize : progressSize;
  const radialCenter = useMemo(
    () => progressSize && radialRelativeCenter(progressSize, props.radialCenterOffset ?? ZERO),
    [progressSize, props.radialCenterOffset]
  );
  const radialInitialAngle = normalizeRadialInitialAngle(props.radialInitialAngle);
  const radialGeometry = useMemo(() => {
    if (!drawPolygon || !radialSize || !radialCenter) return null;
    return radialFillGeometry(
      fillMode,
      radialVal,
      radialInitialAngle,
      radialCenter,
      radialSize,
      ZERO,
      progress.polygonRegion
    );
  }, [
    drawPolygon,
    radialVal,
    radialSize,
    fillMode,
    radialInitialAngle,
    radialCenter,
    progress.polygonRegion,
  ]);

  const progressRect = useMemo(() => {
    if (!sourceSize || !radialSize) return null;
    // texture_progress_bar.cpp:455-489
    const draw = isRadialMode
      ? radialVal === 1 && {
          offset: progressOffset,
          size: radialSize,
          region: { x: 0, y: 0, w: sourceSize.x, h: sourceSize.y },
        }
      : !ninePatchStretch && linearProgressDraw(fillMode, ratio, sourceSize, progressOffset);
    if (!draw) return null;
    return progress.sheetCell ? drawOnSheet(draw, progress.sheetCell) : draw;
  }, [
    sourceSize,
    radialSize,
    isRadialMode,
    radialVal,
    ninePatchStretch,
    fillMode,
    ratio,
    progressOffset,
    progress.sheetCell,
  ]);
  const cropped = useCroppedTexture(
    progress,
    isRadialMode && !progress.isPlaceholder ? undefined : progressRect?.region
  );
  const progressDrawn = isRadialMode && !progress.isPlaceholder ? progressTexture : cropped;

  return (
    <>
      {!ninePatchStretch && (
        <ImageLayer layer={under} renderOrder={renderOrder} color={underColor} opacity={underColorSrgb.a} />
      )}
      {underNinePatch && (
        <CanvasItemGroup position={[underNinePatch.offset.x, -underNinePatch.offset.y, 0]}>
          <TexturedFillMesh
            geometry={underNinePatch.geometry}
            texture={under.texture!}
            color={underColor}
            opacity={underColorSrgb.a}
            renderOrder={renderOrder}
          />
        </CanvasItemGroup>
      )}

      {progressNinePatch && (
        <CanvasItemGroup position={[progressNinePatch.offset.x, -progressNinePatch.offset.y, 0]}>
          <TexturedFillMesh
            geometry={progressNinePatch.geometry}
            texture={progressTexture!}
            color={progressColor}
            opacity={progressColorSrgb.a}
            renderOrder={renderOrder}
          />
        </CanvasItemGroup>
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
      {progressRect && progressDrawn && (
        <PositionedIcon
          rect={{
            x: progressRect.offset.x,
            y: progressRect.offset.y,
            w: progressRect.size.x,
            h: progressRect.size.y,
          }}
          texture={progressDrawn}
          clipUv={progress.sheetCell?.filterClip}
          color={progressColor}
          opacity={progressColorSrgb.a}
          renderOrder={renderOrder}
          canvasKey={renderOrder}
        />
      )}

      {!ninePatchStretch && (
        <ImageLayer layer={over} renderOrder={renderOrder} color={overColor} opacity={overColorSrgb.a} />
      )}
      {overNinePatch && (
        <CanvasItemGroup position={[overNinePatch.offset.x, -overNinePatch.offset.y, 0]}>
          <TexturedFillMesh
            geometry={overNinePatch.geometry}
            texture={over.texture!}
            color={overColor}
            opacity={overColorSrgb.a}
            renderOrder={renderOrder}
          />
        </CanvasItemGroup>
      )}
    </>
  );
}
