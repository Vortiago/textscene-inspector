import { useLayoutEffect, useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { CanvasItemTextureSampler } from '../canvasItemTextureSampler';
import type { CanvasItemTint } from '../canvasItemModulate';
import { useCanvasColorSpace } from '../canvasColorSpace';
import type { CanvasClip } from '../lighting2d/lightPassHost';
import type { CanvasItemMaterialProperties } from '../../resources/materials/canvasitemmaterial/types';
import type { ShaderText } from '../../resources/materials/shadermaterial/types';
import { registerCanvasGroup } from './canvasGroupPass';
import type { CanvasGroupWindow } from './groupWindow';
import { useGroupFit } from './useGroupFit';
import { useGroupBuffer } from './compositeBuffer';
import { TemplateGroupRect } from './TemplateGroupRect';
import { canvasPixelRect } from './canvasPixels';
import { GroupLevels } from '../canvasBackBuffer/groupLevels';
import { useBlurLoad } from '../canvasBackBuffer/canvasScreen';
import { useDisposeOnRelease } from '../useDisposeOnRelease';
import type { TargetRect } from '../canvasBackBuffer/copyPlan';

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
  // Nothing while the shader loads: the pass places no rect.
  if (!inForce) return null;
  return (
    <TemplateGroupRect
      finalModulate={props.tint.self}
      sampler={props.sampler}
      // A material in force draws the rect in place of the default canvas group shader (`:2213`).
      composite={props.shader ?? (props.material ? inForce : null)}
      plain={inForce}
      buffer={buffer.texture}
      place={place}
    />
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
