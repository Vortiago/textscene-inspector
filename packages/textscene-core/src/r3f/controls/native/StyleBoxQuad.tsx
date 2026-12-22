/**
 * Draws a resolved StyleBox (`ResolvedStyleBox`, `native/parseStyleBox.ts`) as
 * canvas geometry. Flat, empty and line boxes share the vertex-coloured
 * `styleBoxFlatGeometry` path: a line is a one-colour flat fill at its own draw
 * rect (`styleBoxLineDrawRect`). A texture box is a nine-patch mesh.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import { useMemo } from 'react';
import * as THREE from 'three';
import { styleBoxFlatGeometry } from './styleBoxFlatGeometry';
import { isDrawn, type StyleBoxFlatData } from './styleBoxFlat';
import {
  isStyleBoxLine,
  isStyleBoxTexture,
  type ResolvedStyleBox,
  type StyleBoxLineBox,
  type StyleBoxTextureBox,
} from './parseStyleBox';
import type { StyleBoxLineData } from '../../../resources/styles/stylebox/line';
import type { StyleBoxTextureData } from '../../../resources/styles/stylebox/texture';
import { styleBoxLineDrawRect } from './styleBoxLineGeometry';
import { ninePatchMesh } from './ninePatchMesh';
import { rect2GrowIndividual, type Rect2 } from '../../../godot/math/rect2';
import { useControlClipPlanes } from './controlClipping';
import {
  multiplyModulate,
  useItemLinearColor,
  useVertexColorTint,
  WHITE_MODULATE,
} from '../../canvasItemModulate';
import { useCanvasItemMerge } from '../../components/LitCanvasItemPixels';
import { materialProgramInputs } from '../../materialProgramInputs';
import { canvasMapProps } from '../../canvas2DTextureDecode';
import {
  useCanvasItemViewSampler,
  useCanvasTextureSampler,
  useResolvedTextureSampler,
} from '../../canvasItemTextureSampler';
import { ninePatchRegion, useRectTexture, useRectTextureView } from './rectTexture';
import { imageSize } from '../../../resources/formats/image/imagePixels';
import { sizeWithArea } from '../../../resources/textures/textureSize';
import type { Rgba } from '../../../godot/math/math';
import { useDisposeOnRelease } from '../../useDisposeOnRelease';
import { useCanvasColorSpace } from '../../canvasColorSpace';

interface StyleBoxQuadProps {
  styleBox: ResolvedStyleBox;
  rect: Rect2;
  /**
   * A CanvasItem tint in raw sRGB with alpha: `useCanvasItemTint`'s `own`, never its
   * linear `color`. A flat box has two base colours and a decode downstream, so the
   * tint multiplies in before it. Defaults to `WHITE_MODULATE`, no tint.
   */
  color?: Rgba;
  /**
   * Paint order in the 2D transparent bucket. Nothing writes depth, so three's sort,
   * which reads `renderOrder` before distance, alone decides which Control covers
   * which. Without it, `z_index` and `CanvasLayer.layer` are ignored.
   */
  renderOrder: number;
}

function styleBoxKindOf(box: ResolvedStyleBox): 'flat' | 'empty' | 'line' | 'texture' {
  return 'styleBoxKind' in box ? box.styleBoxKind : 'flat';
}

/** Whether `<StyleBoxQuad>` can draw `box`: a line or texture box may, an empty or clear flat box never does. */
export function mayDrawStyleBox(box: ResolvedStyleBox): boolean {
  return isStyleBoxLine(box) || isStyleBoxTexture(box) || isDrawn(box);
}

/**
 * A `StyleBoxLine` as a one-colour flat fill with no border, corner or shadow:
 * the two-triangle rect `StyleBoxLine::draw`'s `canvas_item_add_rect` paints.
 */
function lineAsFlatStyleBox(line: StyleBoxLineData): StyleBoxFlatData {
  return {
    bgColor: line.color,
    borderColor: line.color,
    borderWidth: { left: 0, top: 0, right: 0, bottom: 0 },
    cornerRadius: { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 },
    expandMargin: { left: 0, top: 0, right: 0, bottom: 0 },
    contentMargin: { left: 0, top: 0, right: 0, bottom: 0 },
    drawCenter: true,
    borderBlend: false,
    antiAliased: false,
    aaSize: 1,
    cornerDetail: 1,
    skew: { x: 0, y: 0 },
    shadowColor: { r: 0, g: 0, b: 0, a: 0 },
    shadowSize: 0,
    shadowOffset: { x: 0, y: 0 },
  };
}

export function StyleBoxQuad({ styleBox, rect, color, renderOrder }: StyleBoxQuadProps) {
  // `styleBoxFlatGeometry` emits absolute Godot coordinates, +Y down, and the
  // walker has already placed this group at `[rect.x, -rect.y, 0]`. So only the
  // size reaches the geometry, and a wrapping group flips Y.
  const size = useMemo(() => ({ x: 0, y: 0, w: rect.w, h: rect.h }), [rect.w, rect.h]);
  const kind = styleBoxKindOf(styleBox);
  const clippingPlanes = useControlClipPlanes();
  const canvasItemMerge = useCanvasItemMerge();

  const { flatBox, flatRect } = useMemo(() => {
    if (kind === 'line') {
      const line = (styleBox as StyleBoxLineBox).line;
      return { flatBox: lineAsFlatStyleBox(line), flatRect: styleBoxLineDrawRect(size, line) };
    }
    return { flatBox: styleBox, flatRect: size };
  }, [styleBox, size, kind]);
  const tint = useVertexColorTint(color ?? WHITE_MODULATE);
  const vertexTint = tint.vertex;
  const tintedStyleBox = useMemo(() => tintStyleBox(flatBox, vertexTint), [flatBox, vertexTint]);
  // Not built for a texture box, but the hook always runs, so the hook order
  // never depends on `kind`.
  const flatGeometry = useMemo(
    () => (kind === 'texture' || !isDrawn(flatBox) ? null : buildGeometry(tintedStyleBox, flatRect)),
    [tintedStyleBox, flatBox, flatRect, kind]
  );
  // R3F does not dispose a geometry passed through `attach="geometry"`.
  useDisposeOnRelease(flatGeometry);

  if (kind === 'texture') {
    const texture = (styleBox as StyleBoxTextureBox).texture;
    return (
      <StyleBoxTextureMesh
        texture={texture}
        rect={size}
        tint={color ?? WHITE_MODULATE}
        renderOrder={renderOrder}
        clippingPlanes={clippingPlanes as THREE.Plane[]}
      />
    );
  }

  if (!flatGeometry) return null;

  const program = materialProgramInputs({
    props: {
      color: tint.color,
      opacity: tint.opacity,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      clippingPlanes: clippingPlanes as THREE.Plane[],
      // Godot ramps a `border_blend` between sRGB vertex colours (`style_box_flat.cpp:380,389`), and
      // linear endpoints move the midpoint, so the vertex colours stay sRGB until their decode.
      defines: tint.defines,
    },
    // Single pass: `StyleBoxFlat::draw` emits rings in painter's order, and its
    // `(i, i+2, i+1)` pattern (`style_box_flat.cpp:403-408`) gives each ring quad's
    // two triangles opposite winding. Two passes would drop a wedge per corner
    // step and draw shadow slivers over the border.
    merge: canvasItemMerge,
  });

  return (
    // The flip group carries `renderOrder` too: three takes an object's place from
    // its nearest enclosing group (`canvasPaintOrder.ts`), so a bare group would
    // reset every StyleBox to the front of the canvas.
    <group scale={[1, -1, 1]} renderOrder={renderOrder}>
      <mesh renderOrder={renderOrder}>
        <primitive object={flatGeometry} attach="geometry" />
        <meshBasicMaterial key={program.key} {...program.props} />
      </mesh>
    </group>
  );
}

function buildGeometry(styleBox: StyleBoxFlatData, rect: Rect2): THREE.BufferGeometry | null {
  const { positions, indices, colors } = styleBoxFlatGeometry(styleBox, rect);
  if (positions.length === 0) return null;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(indices);
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colors), 4));
  return geometry;
}

/**
 * Multiplies a tint into a flat or line StyleBox's base colours in raw sRGB, ahead
 * of the one sRGB→linear conversion in `styleBoxFlatGeometry`.
 */
function tintStyleBox(styleBox: StyleBoxFlatData, tint: Rgba): StyleBoxFlatData {
  if (tint.r === 1 && tint.g === 1 && tint.b === 1 && tint.a === 1) return styleBox;
  return {
    ...styleBox,
    bgColor: multiplyModulate(styleBox.bgColor, tint),
    borderColor: multiplyModulate(styleBox.borderColor, tint),
  };
}

interface StyleBoxTextureMeshProps {
  texture: StyleBoxTextureData;
  /** Zero-origin, size only. */
  rect: Rect2;
  /** Raw sRGB CanvasItem tint; multiplied with `texture.modulateColor` below. */
  tint: Rgba;
  renderOrder: number;
  clippingPlanes: THREE.Plane[];
}

function StyleBoxTextureMesh({ texture, rect, tint, renderOrder, clippingPlanes }: StyleBoxTextureMeshProps) {
  const canvasItemMerge = useCanvasItemMerge();
  const canvasSpace = useCanvasColorSpace();
  const binding = useRectTexture(texture.texture, { drawBase: true });
  const { texture: rawTexture, sheetCell, canvas } = binding;

  const draw = useMemo(() => {
    const textureSize = sizeWithArea(imageSize(rawTexture?.image));
    if (!textureSize) return null;
    const placed = ninePatchRegion(rect, texture.regionRect, sheetCell);
    // style_box_texture.cpp:170-176
    const drawRect = rect2GrowIndividual(placed.rect, texture.expandMargin);

    return ninePatchMesh(
      {
        rectSize: { x: drawRect.w, y: drawRect.h },
        textureSize,
        regionOffset: placed.regionOffset,
        regionSize: placed.regionSize,
        margin: texture.margin,
        axisH: texture.axisStretchHorizontal,
        axisV: texture.axisStretchVertical,
        drawCenter: texture.drawCenter,
      },
      drawRect
    );
  }, [rawTexture, rect, texture, sheetCell]);
  useDisposeOnRelease(draw?.geometry);

  const sampler = useCanvasTextureSampler(useResolvedTextureSampler(), canvas);
  const drawnTexture = useRectTextureView(draw ? binding : null, useCanvasItemViewSampler(sampler));

  // The last `canvas_item_add_nine_patch` argument, `modulate_color`
  // (`style_box_texture.cpp:183`), times the owner's accumulated modulate.
  const combinedTint = useMemo(
    () => multiplyModulate(tint, texture.modulateColor),
    [tint, texture.modulateColor]
  );
  const linearColor = useItemLinearColor(combinedTint);

  const program =
    draw &&
    drawnTexture &&
    materialProgramInputs({
      props: {
        ...canvasMapProps(drawnTexture, canvasSpace),
        injection: draw.injection,
        color: linearColor,
        opacity: combinedTint.a,
        transparent: true,
        depthWrite: false,
        clippingPlanes,
      },
      merge: canvasItemMerge,
    });

  return (
    <group scale={[1, -1, 1]} renderOrder={renderOrder}>
      {/* three draws equal orders by object id, so the mesh mounts before its image lands, under the text. */}
      <mesh renderOrder={renderOrder} visible={Boolean(program)}>
        {program && (
          <>
            <primitive object={draw.geometry} attach="geometry" />
            <meshBasicMaterial key={program.key} {...program.props} />
          </>
        )}
      </mesh>
    </group>
  );
}
