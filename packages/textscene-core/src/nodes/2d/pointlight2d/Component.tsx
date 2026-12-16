/**
 * PointLight2D draws nothing on the canvas, as in Godot: it adds its light texture to the
 * accumulation buffer every lit canvas item multiplies its albedo against
 * (`r3f/lighting2d/CanvasLight2D`). CanvasItem2D supplies transform, `visible` and z.
 */

import * as THREE from 'three';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { CanvasItem2D } from '../../../r3f/components/CanvasItem2D';
import { useDecalAtlasMember } from '../../../resources/textures/animatedtexture/context';
import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { useDecodedTexture2DSlot, useDrawnTexture2D } from '../../../resources/useTexture2D';
import type { ImageSize } from '../../../resources/formats/image/imageSize';
import type { AnimatedTexturePlayer } from '../../../resources/textures/animatedtexture/player';
import type { AtlasTextureData } from '../../../resources/textures/atlastexture/types';
import { TEXTURE_2D } from '../../../resources/textures/texture2d/kind';
import type { Texture2D } from '../../../resources/textures/texture2d/types';
import { NONE, type Read } from '../../../resources/reading/read';
import { useNodeReference, useReferencedResource, type ScopedReference } from '../../../resources/reading';
import { KNOWN_TEXTURE_2D_SIZE } from '../../../resources/textures/texture2d/sizeAtLoad';
import type { ViewSampler } from '../../../resources/textures/textureView';
import { useEditRects, usePublishEditRect } from '../../../r3f/editRect/editRects';
import type { Rect2 } from '../../../godot/math/rect2';
import { atlasTextureSize } from '../../../resources/textures/atlastexture/decode';
import { pointLight2DEditRect } from './editRect';
import { useTextureView } from '../../../r3f/useTextureView';
import { useSceneResources } from '../../../r3f/SceneResourcesContext';
import type { PointLight2DProperties } from './types';
import { CanvasLight2D } from '../../../r3f/lighting2d/CanvasLight2D';
import { useLight2DEnabled } from '../lights/shared/useLight2DEnabled';

/**
 * Godot resolves a canvas item's DEFAULT repeat to the viewport's DISABLED default
 * (`viewport.h:419-420`, `renderer_canvas_render_rd.cpp:2344`), and the light-texture
 * tap uses that item sampler (`canvas.glsl:774-782`). The light texture states clamp and never
 * inherits a Repeat from the shared producer. A clamp-tagged entry is reused as it is.
 */
const COOKIE_SAMPLER: ViewSampler = { colorSpace: THREE.NoColorSpace, wrap: THREE.ClampToEdgeWrapping };

export function PointLight2D({ node, children }: NodeComponentProps) {
  const props = node.properties as PointLight2DProperties;
  const isEnabled = useLight2DEnabled(props);

  // `useTexture2D` resolves a GradientTexture2D, a gradient-less one to Godot's placeholder at its
  // own size (`renderer_viewport.cpp:455-460`). The plain view, as `COOKIE_SAMPLER` reads texels raw.
  const scope = useSceneResources();
  const editRects = useEditRects();
  const reference = useNodeReference(props.texture, scope);
  const read = useReferencedResource(reference, TEXTURE_2D);
  const previous = useRef<{ reference: ScopedReference; read: Read<Texture2D> }>({ reference, read: NONE });
  const rid = read.value?.form === 'atlas' ? read.value.sheet : read;
  // The renderer rejects a CanvasTexture RID before changing the light (renderer_canvas_render_rd.cpp:946).
  const rejected = rid.value?.form === 'canvas';
  const assigned = useMemo(() => ({ reference, read }), [reference, read]);
  const accepted = rejected || rid.status === 'pending' ? previous.current : assigned;
  useLayoutEffect(() => {
    previous.current = accepted;
  }, [accepted]);
  const slot = useDrawnTexture2D(accepted.reference, accepted.read, 'plain', undefined, { drawBase: false });
  // A light that draws no quad makes no view: it would clone and upload a light texture nothing draws.
  useDecalAtlasMember(slot.animated?.proxy ?? slot.atlasCell?.sheet ?? slot.texture);
  const cookie = useTextureView(
    isEnabled && !slot.missing ? (slot.animated?.atlas ?? slot.texture) : null,
    COOKIE_SAMPLER
  );
  const atlas = accepted.read.value?.form === 'atlas' ? accepted.read.value.atlas : null;
  usePointLightEditRect(rejected ? undefined : slot.size, rejected ? undefined : slot.animated, atlas, props);

  // A disabled light still draws its children: `enabled` switches the light alone. With no light
  // texture, also one whose file fails to load, the light adds nothing and draws nothing, as Godot's
  // loader leaves the property null (`resource_format_text.cpp:146-154`).
  return (
    <>
      {rejected && editRects && <AssignedLightBounds reference={reference} read={read} props={props} />}
      <CanvasItem2D
        node={node}
        props={props}
        // A light draws no pixels of its own, so its quads read no light and give the per-item cap no rect.
        light={
          cookie ? (
            <CanvasLight2D
              term={{
                kind: 'point',
                cookie,
                animated: slot.animated,
                color: props.color,
                energy: props.energy,
                blendMode: props.blend_mode,
                height: props.height,
                textureScale: props.texture_scale,
                offset: props.offset,
                itemCullMask: props.range_item_cull_mask,
                zMin: props.range_z_min,
                zMax: props.range_z_max,
                layerMin: props.range_layer_min,
                layerMax: props.range_layer_max,
                shadow: {
                  enabled: props.shadow_enabled,
                  itemCullMask: props.shadow_item_cull_mask,
                  color: props.shadow_color,
                  filter: props.shadow_filter,
                  filterSmooth: props.shadow_filter_smooth,
                },
              }}
            />
          ) : null
        }
      >
        {children}
      </CanvasItem2D>
    </>
  );
}

/** The editor reads the assigned texture after an RID rejection (light_2d.cpp:370–413). */
function AssignedLightBounds({
  reference,
  read,
  props,
}: {
  reference: ScopedReference;
  read: Read<Texture2D>;
  props: PointLight2DProperties;
}) {
  const slot = useDecodedTexture2DSlot(reference, read, 'plain', false);
  const sheet = slot.result.size ?? slot.sheetSize;
  const measured = slot.atlas ? atlasTextureSize(slot.atlas, sheet ?? null) : sheet;
  const atLoad = useReferencedResource(measured ? null : reference, KNOWN_TEXTURE_2D_SIZE).value;
  const size = measured ?? (atLoad && { width: atLoad.x, height: atLoad.y });
  usePointLightEditRect(size ?? undefined, slot.result.animated, slot.atlas, props);
  return null;
}

function usePointLightEditRect(
  size: ImageSize | undefined,
  player: AnimatedTexturePlayer | undefined,
  atlas: AtlasTextureData | null,
  props: PointLight2DProperties
): void {
  const followSize = useCallback(
    (publish: (rect: Rect2) => void) =>
      player!.onSize((size) => {
        const reported = atlas ? atlasTextureSize(atlas, size) : size;
        const rect = pointLight2DEditRect(reported ?? undefined, props.texture_scale, props.offset);
        if (rect) publish(rect);
      }),
    [player, atlas, props.texture_scale, props.offset]
  );
  usePublishEditRect(
    pointLight2DEditRect(size, props.texture_scale, props.offset),
    player ? followSize : undefined
  );
}
