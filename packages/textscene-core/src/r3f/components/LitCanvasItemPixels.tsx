/**
 * A canvas item's own pixels and their light list: the object the per-item cap measures for the
 * item's rect, and the material state each surface inside takes from it.
 */

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { LIT_ITEM_USER_DATA } from '../lighting2d/itemLightCap';
import type { TemplateDrawClaims } from '../lighting2d/templateDrawClaims';
import {
  useLitItem,
  useSurfaceLighting,
  type ItemTemplateLighting,
  type LitItem,
} from '../lighting2d/useLitItem';
import type { CanvasItemLightingProps } from '../lighting2d/canvasItemLighting';
import type { CanvasItemSurface } from '../lighting2d/normalMappedLighting';
import { canvasItemFacing, type CanvasItemFacing } from '../canvasItemFacing';
import {
  canvasItemBlendState,
  type CanvasItemBlendState,
} from '../../resources/materials/canvasitemmaterial/renderer';
import { type CanvasItemMaterialProperties } from '../../resources/materials/canvasitemmaterial/types';
import { CanvasItemMaterialBlendMode } from '../../godot/scene/canvasItemMaterial';
import { useClipMask } from '../canvasGroup/ClipMaskContext';
import { CanvasItemPixels } from '../canvasItemPixels';
import { composeInjections } from '../materialProgramInputs';
import { vertexSnapInjection } from '../vertexSnap';
import { useSnaps2DTransformsToPixel, useSnaps2DVerticesToPixel } from '../contexts/PixelSnapContext';

/**
 * What every canvas-item mesh merges into its material, as one `materialProgramInputs` part: the
 * facing, the blend state of the material in force and the light-list sampling, in that order, so
 * the lighting's forced `transparent` wins.
 */
export type CanvasItemPixelMaterial = CanvasItemFacing & CanvasItemBlendState & CanvasItemLightingProps;

/** Undefined outside a lit item, where a mesh stays unlit as every 3D consumer needs. */
const CanvasItemPixelMaterialContext = createContext<CanvasItemPixelMaterial | undefined>(undefined);
CanvasItemPixelMaterialContext.displayName = 'CanvasItemPixelMaterialContext';

/**
 * The pixel material of the enclosing lit canvas item, for a leaf mesh deep inside a painter that
 * the item's `children` render prop does not reach.
 *
 * @canonical The lit pixel material of the enclosing canvas item
 */
export function useCanvasItemPixelMaterial(): CanvasItemPixelMaterial | undefined {
  return useContext(CanvasItemPixelMaterialContext);
}

/**
 * The `materialProgramInputs` `merge` of a leaf mesh in a canvas item: the facing, then the lit
 * pixel material of the enclosing item. A leaf outside one stays unlit.
 */
export function useCanvasItemMerge(): [CanvasItemFacing, CanvasItemPixelMaterial | undefined] {
  const pixelMaterial = useCanvasItemPixelMaterial();
  return useMemo(() => [canvasItemFacing(), pixelMaterial], [pixelMaterial]);
}

interface LitCanvasItemProps {
  material: CanvasItemMaterialProperties | null;
  /** The item's `light_mask`, Godot's default 1 (`canvas_item.h:98`) when unset. */
  lightMask: number | undefined;
  /** The item's `z_final`, which a light's z window tests. */
  zFinal: number;
  children: ReactNode;
}

/** What a surface inside a lit item reads: the item, and the blend state of its material. */
interface LitItemScope {
  item: LitItem;
  blendMode: CanvasItemMaterialProperties['blendMode'];
}

const LitItemScopeContext = createContext<LitItemScope | undefined>(undefined);
LitItemScopeContext.displayName = 'LitItemScopeContext';

/** What a template draw of the lit item around a component reads of its lights, null outside one. */
const TemplateLightingContext = createContext<ItemTemplateLighting | null>(null);
TemplateLightingContext.displayName = 'TemplateLightingContext';

export function useTemplateLighting(): ItemTemplateLighting | null {
  return useContext(TemplateLightingContext);
}

type ClaimTemplateDraw = TemplateDrawClaims['claim'];

/** Null outside an item whose own pixels a template draw can take, such as a tile run's own mesh. */
const TemplateDrawContext = createContext<ClaimTemplateDraw | null>(null);
TemplateDrawContext.displayName = 'TemplateDrawContext';

export const TemplateDrawClaimProvider = TemplateDrawContext.Provider;

/** The claim a template draw of the enclosing item's pixels makes while it draws them. */
export function useTemplateDrawClaim(): ClaimTemplateDraw | null {
  return useContext(TemplateDrawContext);
}

/** The `z_final` of the lit item around a mesh, 0 outside one. */
const ItemZFinalContext = createContext(0);
ItemZFinalContext.displayName = 'ItemZFinalContext';

function blendModeOf(material: CanvasItemMaterialProperties | null) {
  return material?.blendMode ?? CanvasItemMaterialBlendMode.MIX;
}

/**
 * The pixel material of one surface of `item`, lit with `surface` or with no normal map while it is
 * null. It declares a light read only while `isDrawn`.
 */
function usePixelMaterial(
  item: LitItem,
  blendMode: CanvasItemMaterialProperties['blendMode'],
  surface: CanvasItemSurface | null,
  isDrawn: boolean,
  hasShaderNormal: boolean
): CanvasItemPixelMaterial {
  const lighting = useSurfaceLighting(item, surface, isDrawn, hasShaderNormal);
  const clipMask = useClipMask();
  const vertexSnap = vertexSnapInjection(useSnaps2DVerticesToPixel());
  return useMemo(
    () => ({
      ...canvasItemFacing(),
      ...canvasItemBlendState(blendMode),
      ...lighting,
      injection: composeInjections([lighting.injection, vertexSnap, clipMask?.injection])!,
    }),
    [blendMode, lighting, vertexSnap, clipMask]
  );
}

/** The object of the pixels of `item`, and what they read of it. */
function ItemPixels({ item, zFinal, children }: { item: LitItem; zFinal: number; children: ReactNode }) {
  const snapsToPixel = useSnaps2DTransformsToPixel();
  return (
    <CanvasItemPixels ref={item.geometryRef} userData={LIT_ITEM_USER_DATA} snapsToPixel={snapsToPixel}>
      <ItemZFinalContext.Provider value={zFinal}>
        <TemplateLightingContext.Provider value={item.template}>{children}</TemplateLightingContext.Provider>
      </ItemZFinalContext.Provider>
    </CanvasItemPixels>
  );
}

/** Each surface calls `usePixelMaterial` with its own maps, and a tile item has one per atlas source. */
export function LitCanvasItem({ material, lightMask, zFinal, children }: LitCanvasItemProps) {
  const item = useLitItem({ material, lightMask, zFinal });
  const blendMode = blendModeOf(material);
  const scope = useMemo(() => ({ item, blendMode }), [item, blendMode]);
  return (
    <ItemPixels item={item} zFinal={zFinal}>
      <LitItemScopeContext.Provider value={scope}>{children}</LitItemScopeContext.Provider>
    </ItemPixels>
  );
}

interface LitCanvasItemPixelsProps extends Omit<LitCanvasItemProps, 'children'> {
  /** The normal and specular maps of the item's pixels, or null to light them flat. */
  surface?: CanvasItemSurface | null;
  /** Until a template claims the draw, its normal map still selects the light list. */
  hasShaderNormal?: boolean;
  /** Whether the item draws any pixels. One that draws none declares no light read. */
  isDrawn?: boolean;
  /** A render prop for a mesh that merges the pixel material itself, else leaves read the context. */
  children: ReactNode | ((pixelMaterial: CanvasItemPixelMaterial) => ReactNode);
}

/** A lit canvas item whose pixels are one surface, with no component between the item and its pixels. */
export function LitCanvasItemPixels({
  material,
  lightMask,
  zFinal,
  surface = null,
  hasShaderNormal = false,
  isDrawn = true,
  children,
}: LitCanvasItemPixelsProps) {
  const item = useLitItem({ material, lightMask, zFinal });
  const pixelMaterial = usePixelMaterial(item, blendModeOf(material), surface, isDrawn, hasShaderNormal);
  return (
    <ItemPixels item={item} zFinal={zFinal}>
      <TemplateDrawContext.Provider value={item.claims.claim}>
        <CanvasItemPixelMaterialContext.Provider value={pixelMaterial}>
          {typeof children === 'function' ? children(pixelMaterial) : children}
        </CanvasItemPixelMaterialContext.Provider>
      </TemplateDrawContext.Provider>
    </ItemPixels>
  );
}

// renderer_canvas_cull.cpp:319-324
/** The pixels of a scroll bar, a window frame or another canvas item the engine builds itself. */
export function BuiltControlPixels({ children }: { children: ReactNode }) {
  const zFinal = useContext(ItemZFinalContext);
  return (
    <LitCanvasItemPixels material={null} lightMask={undefined} zFinal={zFinal}>
      {children}
    </LitCanvasItemPixels>
  );
}
