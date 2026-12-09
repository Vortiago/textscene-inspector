import { useLayoutEffect, useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { CanvasItemPixelMaterial } from '../components/LitCanvasItemPixels';
import type { CanvasItemTextureSampler } from '../canvasItemTextureSampler';
import type { CanvasItemTint } from '../canvasItemModulate';
import { canvasNumbersOf, useCanvasColorSpace, type CanvasColorSpace } from '../canvasColorSpace';
import { CanvasSurfaceMaterial } from '../canvasMesh/CanvasSurfaceMaterial';
import type { CanvasClip } from '../lighting2d/lightPassHost';
import type { Rgba } from '../../godot/math/math';
import type { CanvasItemMaterialProperties } from '../../resources/materials/canvasitemmaterial/types';
import type { ShaderText } from '../../resources/materials/shadermaterial/types';
import { registerCanvasGroup } from './canvasGroupPass';
import { canvasGroupRectTag } from './keyedScene';
import type { CanvasGroupWindow } from './groupWindow';
import { useGroupFit } from './useGroupFit';
import { useCompositeMaterial, useGroupBuffer } from './compositeBuffer';
import { TemplateGroupRect } from './TemplateGroupRect';
import { boxInSpaceOf } from './groupRectCommand';
import { canvasPixelRect } from './canvasPixels';
import { GroupLevels } from '../canvasBackBuffer/groupLevels';
import { useBlurLoad } from '../canvasBackBuffer/canvasScreen';
import { useDisposeOnRelease } from '../useDisposeOnRelease';
import type { TargetRect } from '../canvasBackBuffer/copyPlan';

/** A unit square at the origin, which each rect mesh scales to the fitted rect. */
const UNIT_SQUARE = new THREE.PlaneGeometry(1, 1);

export interface CompositeGroupRectProps {
  window: CanvasGroupWindow;
  tint: CanvasItemTint;
  /** The CanvasItemMaterial in force, which replaces the group shader with a plain rect. */
  material: CanvasItemMaterialProperties | null;
  /** The group's own canvas_item shader. */
  shader: ShaderText | null;
  /** The translated form's shader for a group with no shader of its own (`materialShaderOf`). */
  materialShader: ShaderText | null;
  sampler: CanvasItemTextureSampler;
  pixelMaterial: CanvasItemPixelMaterial;
  fitMargin: number;
  clearMargin: number;
  /** `use_mipmaps`: the buffer's levels blur over the rect once the group is drawn. */
  usesMipmaps: boolean;
}

/** `rect` is null while the group draws nothing. `isPlain` asks for the rect that reads no buffer. */
export type PlaceGroupRect = (rect: THREE.Box3 | null, isPlain: boolean) => void;

/** Plain for a CanvasItemMaterial or a nested group (`renderer_canvas_render_rd.cpp:812`, `:2207`). */
export function CompositeGroupRect(props: CompositeGroupRectProps) {
  const space = useCanvasColorSpace();
  const buffer = useGroupBuffer(space);
  const place = useRef<PlaceGroupRect>(() => {});
  useGroupRectEntry(props, buffer, place);
  const inForce = props.shader ?? props.materialShader;
  const classicPlace = useRef<PlaceGroupRect>(() => {});
  if (!inForce)
    return (
      <ClassicGroupRect tint={props.tint} pixelMaterial={props.pixelMaterial} buffer={buffer} place={place} />
    );
  return (
    <>
      <ClassicGroupRect
        tint={props.tint}
        pixelMaterial={props.pixelMaterial}
        buffer={buffer}
        place={classicPlace}
      />
      <TemplateGroupRect
        finalModulate={props.tint.self}
        sampler={props.sampler}
        // A material in force draws the rect in place of the default canvas group shader (`:2213`).
        composite={props.shader ?? (props.material ? inForce : null)}
        plain={inForce}
        buffer={buffer.texture}
        place={place}
        fallback={classicPlace}
      />
    </>
  );
}

/** Registers the group with the pass, which fits it each frame through `place`. */
function useGroupRectEntry(
  { window, material, fitMargin, clearMargin, usesMipmaps }: CompositeGroupRectProps,
  buffer: THREE.WebGLRenderTarget,
  place: { readonly current: PlaceGroupRect }
): void {
  const scene = useThree((state) => state.scene);
  const fitRect = useGroupFit({ fitMargin, clearMargin });
  const readsBuffer = material === null;
  const levels = useGroupLevels(usesMipmaps);
  useLayoutEffect(() => {
    const fitAndPlace = (drawn: readonly THREE.Box3[], frameClip: CanvasClip | null, isPlain: boolean) => {
      const rects = fitRect(drawn, frameClip);
      place.current(rects && rects.fitted, isPlain);
      if (levels && rects)
        levels.place(frameClip ? canvasTargetRect(rects.cleared, frameClip) : WHOLE_TARGET);
      return rects && rects.cleared;
    };
    return registerCanvasGroup(scene, {
      kind: 'composite',
      window,
      buffer: readsBuffer ? buffer : null,
      ...(levels && { levels }),
      fit: (drawn, frameClip) => fitAndPlace(drawn, frameClip, !readsBuffer),
      fitNested: (drawn, frameClip) => fitAndPlace(drawn, frameClip, true),
    });
  }, [scene, window, buffer, readsBuffer, levels, fitRect, place]);
}

const WHOLE_TARGET = { x: 0, y: 0, width: 0, height: 0 } as const;

/** The target pixels `box`, a world box, covers. */
function canvasTargetRect(box: THREE.Box3, frameClip: CanvasClip): TargetRect {
  const { x, y, w, h } = canvasPixelRect(box, frameClip);
  return { x, y, width: w, height: h };
}

/** The group's blurred levels while it uses mipmaps, null without. */
function useGroupLevels(usesMipmaps: boolean): GroupLevels | null {
  const levels = useMemo(() => (usesMipmaps ? new GroupLevels() : null), [usesMipmaps]);
  useDisposeOnRelease(levels);
  useBlurLoad(usesMipmaps);
  return levels;
}

interface ClassicGroupRectProps {
  tint: CanvasItemTint;
  pixelMaterial: CanvasItemPixelMaterial;
  buffer: THREE.WebGLRenderTarget;
  place: { current: PlaceGroupRect };
}

/** The rect through three's materials: the composite material over the buffer, or the plain rect. */
function ClassicGroupRect({ tint, pixelMaterial, buffer, place }: ClassicGroupRectProps) {
  const space = useCanvasColorSpace();
  const compositeMaterial = useCompositeMaterial(buffer);
  useLayoutEffect(() => {
    writeCompositeColour(compositeMaterial.uniforms.colour!.value as THREE.Vector4, tint.self, space);
  }, [compositeMaterial, tint.self, space]);
  const composite = useRef<THREE.Mesh>(null);
  const plain = useRef<THREE.Mesh>(null);
  useLayoutEffect(() => {
    place.current = (rect, isPlain) => {
      if (composite.current) composite.current.visible = false;
      if (plain.current) plain.current.visible = false;
      const shown = isPlain ? plain.current : composite.current;
      if (rect && shown) placeRect(shown, rect);
    };
  }, [place]);
  const tag = useMemo(canvasGroupRectTag, []);

  // Hidden until the pass fits them: a canvas drawn without the pass shows no unit square.
  return (
    <>
      <mesh
        ref={composite}
        visible={false}
        geometry={UNIT_SQUARE}
        material={compositeMaterial}
        userData={tag}
      />
      <mesh ref={plain} visible={false} geometry={UNIT_SQUARE} userData={tag}>
        <CanvasSurfaceMaterial
          map={null}
          color={tint.color}
          opacity={tint.opacity}
          vertexColors={null}
          drawsPoints={false}
          pixelMaterial={pixelMaterial}
        />
      </mesh>
    </>
  );
}

/** Shows `mesh` over the bounds of `world` in its parent's space. */
function placeRect(mesh: THREE.Mesh, world: THREE.Box3): void {
  const localBox = boxInSpaceOf(mesh.parent!, world);
  localBox.getCenter(mesh.position);
  mesh.position.z = 0;
  mesh.scale.set(localBox.max.x - localBox.min.x, localBox.max.y - localBox.min.y, 1);
  mesh.visible = true;
  // The pass draws the buffers after the scene's last matrix update.
  mesh.updateMatrixWorld();
}

/**
 * The group colour in the numbers the composite writes: sRGB in an sRGB canvas, linear in a
 * linear one, where Godot converts each modulate before it multiplies.
 */
function writeCompositeColour(out: THREE.Vector4, colour: Rgba, space: CanvasColorSpace): void {
  const { r, g, b } = canvasNumbersOf(space, colour);
  out.set(r, g, b, colour.a);
}
