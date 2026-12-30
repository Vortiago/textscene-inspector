/**
 * The shared CanvasItem ritual of a 2D-canvas node (ADR-0006): a named <group>
 * with the Node2D transform, draw order and visibility. `body` draws the node's own
 * pixels with the linear tint, inherited modulate × self_modulate, and scene children
 * render inside what the item hands down (`CanvasParentProvider`).
 */

import { useMemo, useState, type ReactNode, type RefObject } from 'react';
import type { Group } from 'three';
import { CanvasItemClipChildrenMode } from '../../godot/scene/canvasItem';
import { ysortsChildren } from '../canvasPaintOrder';
import type { TscnNode } from '../../parser/types';
import type { Node2DProperties } from '../../nodes/base/node2d/types';
import { node2dGroupMatrix, node2dGroupProps } from '../node2dTransform';
import { Node2DGroup } from '../node2dGroup';
import { canvasItemUserData } from '../snappedCanvasTransform';
import { CanvasSpaceProvider, useCanvasSpace } from '../canvasRootScope';
import { OwnCanvasModulateProvider, type CanvasItemTint } from '../canvasItemModulate';
import { useTextureSamplerOver } from '../canvasItemTextureSampler';
import { CanvasItemSurfaceSource } from '../canvasItemSurface';
import type { CanvasItemTexture } from '../canvasItemTexture';
import { LitCanvasItemPixels, type CanvasItemPixelMaterial } from './LitCanvasItemPixels';
import { useNodePaint } from '../canvasItemPass/nodePaint';
import { useAnimatedRgba, useAnimatedValue } from '../contexts/AnimatedValueContext';
import { CanvasItemGroup, CanvasItemProvider } from './CanvasItemGroup';
import { useResolvedCanvasItemMaterial } from './canvasItemMaterial';
import { CanvasParentProvider, useDrawnCanvasItem } from '../canvasItemPass/inheritedCanvasState';
import { useNodePath } from '../contexts/NodePathContext';
import { patchedNode } from '../nodePatch';
import { PushedModulatesProvider } from '../canvasItemPass/pushedModulates';
import { useSceneResources } from '../SceneResourcesContext';
import { node2dZStep, useCanvasItemState, type CanvasItemState } from '../canvasItemState';
import type { CanvasItemMaterialProperties } from '../../resources/materials/canvasitemmaterial/types';
import type { ShaderText } from '../../resources/materials/shadermaterial/types';
import type { CanvasItemTextureSampler } from '../canvasItemTextureSampler';
import type { CanvasItemSurface } from '../lighting2d/normalMappedLighting';
import { ClipChildrenScope } from '../canvasGroup/ClipChildrenScope';
import { childCanvasItemsTag } from '../canvasGroup/keyedScene';
import type { PaintRange } from '../canvasPaintOrder';
import { CanvasShaderSlot, type CanvasItemCommands } from '../canvasShader/CanvasShaderSlot';
import { CanvasItemInstanceValues, NoCanvasInstanceValues } from '../instanceUniforms/canvasInstanceValues';
import { useUndrawnShaderWarning } from '../canvasShader/undrawnShaderWarning';
import { ShaderInForce } from '../canvasShader/ShaderInForce';

/** No behind ranges: an item that clips nothing draws its behind children outside its group. */
const NO_RANGES: readonly PaintRange[] = [];

/** What a body draws its own pixels with, the material resolved through `use_parent_material`. */
export interface CanvasItemBody {
  readonly tint: CanvasItemTint;
  /** The CanvasItemMaterial in force, or null. */
  readonly material: CanvasItemMaterialProperties | null;
  /** The item's own canvas_item shader. */
  readonly shader: ShaderText | null;
  /** The translated form's shader for an item with no shader of its own (`materialShaderOf`). */
  readonly materialShader: ShaderText | null;
  readonly sampler: CanvasItemTextureSampler;
  /** What each mesh merges: the CanvasItemMaterial's blend state and the light list. */
  readonly pixelMaterial: CanvasItemPixelMaterial;
}

export interface CanvasItem2DProps {
  node: TscnNode;
  props: Node2DProperties;
  /** Renders this node's own pixels, or `null`. */
  body?: (drawn: CanvasItemBody) => ReactNode;
  /**
   * The CanvasTexture `body` draws, if any, with the sampler it draws with. Its normal and
   * specular maps light the pixels, and without a normal map they light flat (`canvas.glsl:652-665`).
   */
  canvasTexture?: CanvasItemTexture;
  /** What a canvas_item shader draws in place of `body`, asked only while one is in force. Null: the body. */
  shadedCommands?: (() => CanvasItemCommands | null) | null;
  /** Whether `body` draws any pixels, true when omitted. A body that draws none declares no light read. */
  isDrawn?: boolean;
  /** Child canvas items drawn in this node's state, a TileMapLayer's quadrants, in place of `body`. */
  ownItems?: (state: CanvasItemState) => ReactNode;
  /** A light's quads, which no modulate cull skips: a canvas light is no item of the cull walk. */
  light?: ReactNode;
  /** An editor gizmo of the node: drawn in its place, outside its pixels, so it declares no light read. */
  gizmo?: ReactNode;
  /** Whether Godot gives the item draw commands that the previewer does not draw, false when omitted. */
  hasUndrawnCommands?: boolean;
  /** A camera can cull the item's own commands while its children stay in view. */
  pixelsRef?: RefObject<Group | null>;
  children?: ReactNode;
}

export function CanvasItem2D({
  node,
  props,
  body,
  canvasTexture,
  shadedCommands,
  isDrawn,
  ownItems,
  light,
  gizmo,
  hasUndrawnCommands = false,
  pixelsRef,
  children,
}: CanvasItem2DProps) {
  const local = useMemo(() => node2dGroupProps(props), [props]);
  const childItemsTag = useMemo(childCanvasItemsTag, []);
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
    visibilityLayer: props.visibility_layer,
    sequence: paint.own,
  });
  const clips = props.clip_children !== CanvasItemClipChildrenMode.DISABLED;
  const behindRanges = clips ? paint.behind : NO_RANGES;
  const { key, zFinal, tint, material, shader, materialShader, isCulled } = state;
  // Null from the ask: the item draws, but the shader draw cannot draw it.
  const shaded = useMemo(
    () => ((shader ?? materialShader) && shadedCommands ? shadedCommands() : undefined),
    [shader, materialShader, shadedCommands]
  );
  useUndrawnShaderWarning(shader, node, shaded === null);
  // A pushed `visible` takes the place of the authored one, as for a Node3D.
  const animatedVisible = useAnimatedValue('visible', (value) => value[0] !== 0);

  const items = isCulled ? null : ownItems?.(state);
  const ownDraw = isCulled ? null : (
    <CanvasItemInstanceValues values={props.instanceShaderParameters}>
      <ClipChildrenScope
        mode={props.clip_children}
        isYSorted={ysortsChildren(node)}
        state={state}
        behindRanges={behindRanges}
        range={paint.range}
        hasUndrawnCommands={hasUndrawnCommands}
      >
        {body && (
          <LitCanvasItemPixels
            material={material}
            lightMask={state.lightMask}
            zFinal={zFinal}
            surface={shaded ? null : surface}
            hasShaderNormal={Boolean(shaded?.canvasTexture?.slot.normalTexture)}
            isDrawn={isDrawn}
          >
            {(pixelMaterial) => {
              const pixels = body({
                tint,
                material,
                shader,
                materialShader,
                sampler: state.sampler,
                pixelMaterial,
              });
              if (!shaded) return pixels;
              return (
                <ShaderInForce
                  shader={shader}
                  materialShader={materialShader}
                  hasMaterial={shader !== null || material !== null}
                >
                  {(inForce, screenTexture) => (
                    <CanvasShaderSlot
                      shader={inForce}
                      {...shaded}
                      finalModulate={tint.self}
                      firstOrder={0}
                      screenTexture={screenTexture}
                    />
                  )}
                </ShaderInForce>
              );
            }}
          </LitCanvasItemPixels>
        )}
      </ClipChildrenScope>
    </CanvasItemInstanceValues>
  );

  // Draw order is `renderOrder`, which three compares before distance, so every canvas item
  // stays in the z=0 plane. three compares the nearest group's order first, so the item's meshes
  // keep their own `renderOrder` for private layering, such as an atlas batch's source index.
  return (
    <Node2DGroup
      name={node.name}
      {...local}
      userData={canvasItemUserData(node)}
      visible={animatedVisible ?? props.visible !== false}
      renderOrder={key}
    >
      <CanvasItemProvider value={key}>
        <OwnCanvasModulateProvider value={tint.canvasModulate}>
          {/* A culled item keeps its group, so a light below it still lights. */}
          {pixelsRef && ownDraw ? <CanvasItemGroup ref={pixelsRef}>{ownDraw}</CanvasItemGroup> : ownDraw}
          {/* Child canvas items of this node in Godot (`tile_map_layer.cpp:349`), so no mask of its own. */}
          {(items || light) && (
            <group renderOrder={key} userData={childItemsTag}>
              <NoCanvasInstanceValues>
                {items}
                {light}
              </NoCanvasInstanceValues>
            </group>
          )}
          {gizmo}
        </OwnCanvasModulateProvider>
        {/* A shader slot binds the whole maps itself. Only the mesh material samples these views. */}
        {!shaded && isDrawn !== false && canvasTexture?.slot.normalTexture && (
          <CanvasItemSurfaceSource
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
    </Node2DGroup>
  );
}
