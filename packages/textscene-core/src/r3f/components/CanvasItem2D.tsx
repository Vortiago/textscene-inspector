/**
 * The shared CanvasItem ritual of a 2D-canvas node (ADR-0006): a named <group>
 * with the Node2D transform, draw order and visibility. `body` draws the node's own
 * pixels with the linear tint, inherited modulate × self_modulate, and scene children
 * render inside what the item hands down (`CanvasParentProvider`).
 */

import { useMemo, useState, type ReactNode } from 'react';
import { CanvasItemClipChildrenMode } from '../../godot/scene/canvasItem';
import { ysortsChildren } from '../canvasPaintOrder';
import type { TscnNode } from '../../parser/types';
import type { Node2DProperties } from '../../nodes/base/node2d/types';
import { node2dGroupMatrix, node2dGroupProps, node2dGroupSpread } from '../node2dTransform';
import { CanvasSpaceProvider, useCanvasSpace } from '../canvasRootScope';
import { OwnCanvasModulateProvider, type CanvasItemTint } from '../canvasItemModulate';
import { useTextureSamplerOver } from '../canvasItemTextureSampler';
import { CanvasItemSurfaceSource } from '../canvasItemSurface';
import type { CanvasItemTexture } from '../canvasItemTexture';
import { LitCanvasItemPixels, type CanvasItemPixelMaterial } from './LitCanvasItemPixels';
import { useNodePaint } from '../canvasItemPass/nodePaint';
import { useAnimatedRgba, useAnimatedValue } from '../contexts/AnimatedValueContext';
import { CanvasItemProvider } from './CanvasItemGroup';
import { useResolvedCanvasItemMaterial } from './canvasItemMaterial';
import { CanvasParentProvider, useDrawnCanvasItem } from '../canvasItemPass/inheritedCanvasState';
import { useNodePath } from '../contexts/NodePathContext';
import { patchedNode } from '../nodePatch';
import { PushedModulatesProvider } from '../canvasItemPass/pushedModulates';
import { useSceneResources } from '../SceneResourcesContext';
import { node2dZStep, useCanvasItemState, type CanvasItemState } from '../canvasItemState';
import type { CanvasItemMaterialProperties } from '../../resources/materials/canvasitemmaterial/types';
import type { CanvasItemSurface } from '../lighting2d/normalMappedLighting';
import { ClipChildrenScope } from '../canvasGroup/ClipChildrenScope';
import type { PaintRange } from '../canvasPaintOrder';

/** No behind ranges: an item that clips nothing draws its behind children outside its group. */
const NO_RANGES: readonly PaintRange[] = [];

interface CanvasItem2DProps {
  node: TscnNode;
  props: Node2DProperties;
  /**
   * Renders this node's own pixels with the own-pixel tint and the CanvasItemMaterial
   * in force, resolved through `use_parent_material`, or `null`. Each mesh merges
   * `pixelMaterial`, which carries that material's blend state and the light list.
   */
  body?: (
    tint: CanvasItemTint,
    material: CanvasItemMaterialProperties | null,
    pixelMaterial: CanvasItemPixelMaterial
  ) => ReactNode;
  /**
   * The CanvasTexture `body` draws, if any, with the sampler it draws with. Its normal and
   * specular maps light the pixels, and without a normal map they light flat (`canvas.glsl:652-665`).
   */
  canvasTexture?: CanvasItemTexture;
  diffuse?: import('three').Texture | null;
  /** Whether `body` draws any pixels, true when omitted. A body that draws none declares no light read. */
  isDrawn?: boolean;
  /**
   * Draws what this node holds that reads no light as its own pixels: a TileMapLayer's rendering
   * quadrants, each a child canvas item with its own light list, or a light's quads. A node that
   * draws them passes no `body`. They take this node's CanvasItem state: its own-pixel tint, the
   * material in force, sampler, `z_final` and keys.
   */
  ownItems?: (state: CanvasItemState) => ReactNode;
  children?: ReactNode;
}

export function CanvasItem2D({
  node,
  props,
  body,
  canvasTexture,
  diffuse,
  isDrawn,
  ownItems,
  children,
}: CanvasItem2DProps) {
  const local = useMemo(() => node2dGroupProps(props), [props]);
  const transform = useMemo(() => node2dGroupSpread(local), [local]);
  // What a canvas root nested below this item cancels: the transform every
  // `<CanvasItem2D>` group between it and the canvas contributes.
  const ambient = useCanvasSpace();
  const canvasSpace = useMemo(() => {
    const own = node2dGroupMatrix(local);
    return ambient ? ambient.clone().multiply(own) : own;
  }, [ambient, local]);
  const path = useNodePath();
  const scope = useSceneResources();
  const pushedModulate = useAnimatedRgba('modulate');
  const drawnNode = useMemo(
    () => patchedNode(node, pushedModulate ? { modulate: pushedModulate } : undefined),
    [node, pushedModulate]
  );
  const { inherited, handedDown } = useDrawnCanvasItem(drawnNode, path, scope);
  // What this node's descendants inherit. Its own pixels sample through the same fold, which the
  // node's component takes before this group exists, so it repeats the call on its own properties.
  const sampler = useTextureSamplerOver(props.texture_filter, props.texture_repeat, inherited.sampler);
  const [surface, setSurface] = useState<CanvasItemSurface | null>(null);
  const paint = useNodePaint(node, path);
  const state = useCanvasItemState({
    inherited,
    modulate: pushedModulate ?? props.modulate,
    selfModulate: useAnimatedRgba('self_modulate') ?? props.self_modulate,
    ...node2dZStep(props),
    material: useResolvedCanvasItemMaterial(
      { ref: props.materialPath, useParentMaterial: props.use_parent_material },
      scope,
      inherited.material
    ),
    sampler,
    lightMask: props.light_mask,
    sequence: paint.own,
  });
  const clips = props.clip_children !== CanvasItemClipChildrenMode.DISABLED;
  const behindRanges = clips ? paint.behind : NO_RANGES;
  const { key, zFinal, tint, material } = state;
  // A pushed `visible` takes the place of the authored one, as for a Node3D.
  const animatedVisible = useAnimatedValue('visible', (value) => value[0] !== 0);

  // Draw order is `renderOrder`, which three compares before distance, so every canvas item
  // stays in the z=0 plane. three compares the nearest group's order first, so the item's meshes
  // keep their own `renderOrder` for private layering, such as an atlas batch's source index.
  return (
    <group
      name={node.name}
      {...transform}
      visible={animatedVisible ?? props.visible !== false}
      renderOrder={key}
    >
      <CanvasItemProvider value={key}>
        <OwnCanvasModulateProvider value={tint.canvasModulate}>
          <ClipChildrenScope
            mode={props.clip_children}
            isYSorted={ysortsChildren(node)}
            state={state}
            behindRanges={behindRanges}
            range={paint.range}
          >
            {body && (
              <LitCanvasItemPixels
                material={material}
                lightMask={state.lightMask}
                zFinal={zFinal}
                surface={surface}
                isDrawn={isDrawn}
              >
                {(pixelMaterial) => body(tint, material, pixelMaterial)}
              </LitCanvasItemPixels>
            )}
            {ownItems?.(state)}
          </ClipChildrenScope>
        </OwnCanvasModulateProvider>
        {canvasTexture?.slot.normalTexture && (
          <CanvasItemSurfaceSource
            diffuse={diffuse}
            slot={canvasTexture.slot}
            sampler={canvasTexture.sampler}
            onSurface={setSurface}
          />
        )}
      </CanvasItemProvider>
      <CanvasParentProvider value={handedDown}>
        <PushedModulatesProvider path={path} modulate={pushedModulate}>
          <CanvasSpaceProvider value={canvasSpace}>{children}</CanvasSpaceProvider>
        </PushedModulatesProvider>
      </CanvasParentProvider>
    </group>
  );
}
