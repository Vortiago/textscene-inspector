import { useLayoutEffect, useRef, type ReactNode } from 'react';
import type * as THREE from 'three';
import type { ShaderText } from '../../resources/materials/shadermaterial/types';
import { CLIP_CHILDREN } from './defaultShaders';
import { useClipMask } from '../canvasGroup/ClipMaskContext';
import { TemplateDrawClaimProvider } from '../components/LitCanvasItemPixels';
import type { ClipMask } from '../canvasGroup/clipMask';

interface ShaderInForceProps {
  /** The item's own canvas_item shader. */
  shader: ShaderText | null;
  /** The shader Godot gives an item with no shader of its own (`materialShaderOf`). */
  materialShader: ShaderText | null;
  /** Whether the item has a material in force, a ShaderMaterial or a CanvasItemMaterial. */
  hasMaterial: boolean;
  /** What the item draws through the classic materials. */
  fallback: ReactNode;
  /** A draw of `shader`, which reads `screenTexture` as its screen texture where one is given. */
  children: (shader: ShaderText, screenTexture?: THREE.Texture) => ReactNode;
}

/** The item's draw through the shader in force, or the classic one, which takes a clip mask itself. */
export function ShaderInForce({
  shader,
  materialShader,
  hasMaterial,
  fallback,
  children,
}: ShaderInForceProps) {
  const mask = useClipMask();
  const inForce = shader ?? materialShader;
  if (!inForce) return <>{fallback}</>;
  if (!mask) return <>{children(inForce)}</>;
  return (
    <>
      <MaskSide mask={mask} isMask={false}>
        {children(inForce)}
      </MaskSide>
      <MaskSide mask={mask} isMask>
        {/* Only the own side claims the pixels: while it falls back, the classic pixels keep their lights. */}
        <TemplateDrawClaimProvider value={null}>
          {children(maskShaderOf(mask, inForce, hasMaterial), mask.buffer)}
        </TemplateDrawClaimProvider>
      </MaskSide>
    </>
  );
}

// A CLIP_ONLY owner's material replaces the clip children shader (`renderer_canvas_render_rd.cpp:2207`).
function maskShaderOf(mask: ClipMask, inForce: ShaderText, hasMaterial: boolean): ShaderText {
  return mask.mode === 'clipOnly' && hasMaterial ? inForce : CLIP_CHILDREN;
}

/** An Object3D, not a Group: three takes the group order from the nearest Group, the item's key. */
function MaskSide({ mask, isMask, children }: { mask: ClipMask; isMask: boolean; children: ReactNode }) {
  const side = useRef<THREE.Object3D>(null);
  useLayoutEffect(
    () =>
      mask.watchMasking((isMasking) => {
        side.current!.visible = isMasking === isMask;
      }),
    [mask, isMask]
  );
  return <object3D ref={side}>{children}</object3D>;
}
