/**
 * The body a Node2D mesh drawer draws through: the CanvasItem ritual of `CanvasItem2D`, the
 * texture's load state, the cycle placeholder, the lighting hand-back and one material for each surface.
 * A drawer states its texture (`useCanvasMeshTexture`) and its surfaces, and nothing else.
 * The tile run (`TileSourceMesh`) and the CanvasGroup rect mount `CanvasSurfaceMaterial` alone.
 */

import { useCallback, useMemo, type ReactNode, type RefObject } from 'react';
import type * as THREE from 'three';
import type { TscnNode } from '../../parser/types';
import type { Node2DProperties } from '../../nodes/base/node2d/types';
import type { CanvasItemMaterialProperties } from '../../resources/materials/canvasitemmaterial/types';
import { geometryPrimitive } from '../../resources/meshes/godotSurface';
import { drawnTag } from '../meshes/meshContent';
import { useArrayColorOf, type CanvasItemTint } from '../canvasItemModulate';
import { CanvasItem2D } from '../components/CanvasItem2D';
import { useWindowedCanvas2DTexture } from '../canvas2DTextureDecode';
import { useAnimatedPixelRect } from '../useTextureView';
import type { CanvasItemPixelMaterial } from '../components/LitCanvasItemPixels';
import { MissingResourcePlaceholder } from '../components/MissingResourcePlaceholder';
import { CanvasSurfaceMaterial, type CanvasSurfaceMaterialProps } from './CanvasSurfaceMaterial';
import {
  LineQuadsFollow,
  RECTANGULAR_LINES,
  useRectangularLines,
  writeLineViewport,
} from './rectangularLineDraw';
import { lineQuadsRaycast } from '../../shaders/canvas/rectangularLines';
import type { CanvasItemCommands } from '../canvasShader/CanvasShaderSlot';
import {
  atlasDraw,
  atlasRectRegion,
  surfaceCommands,
  type CanvasRectRegion,
  type CanvasShaderCommand,
} from '../canvasShader/canvasCommands';
import { WHITE } from '../../shaders/canvas/canvasInstance';
import type { CanvasItemTextureSampler } from '../canvasItemTextureSampler';
import type { AtlasCell } from '../../resources/useTexture2D';
import { imageSize, type ImageSize } from '../../resources/formats/image/imagePixels';
import { DRAWN_TEXTURE, type CanvasMeshTexture } from './useCanvasMeshTexture';
import type { CanvasSurface } from './canvasSurface';

type CanvasSurfaces = readonly CanvasSurface[] | null;
type TextureRect = CanvasRectRegion | { wholeTexture: ImageSize };

/**
 * The surfaces of a drawer whose geometry reads the CanvasItemMaterial in force, as a particles
 * flipbook does: a hook of `input` and the material, which the body calls in one component.
 * `CanvasItem2D` resolves that material, so the drawer cannot. Pass a module-level function: the
 * body calls it as a hook, so a new function each render breaks the hook order.
 */
export interface MaterialSurfaces<Input> {
  readonly input: Input;
  readonly useSurfaces: (input: Input, material: CanvasItemMaterialProperties | null) => CanvasSurfaces;
  /** What a canvas_item shader draws, asked only while one is in force. */
  readonly shadedCommands?: () => readonly CanvasShaderCommand[];
}

interface CanvasMeshBodyProps<Input> {
  node: TscnNode;
  props: Node2DProperties;
  texture: CanvasMeshTexture;
  /**
   * What the item draws for a texture that is unset or failed: Godot's loader leaves a property
   * that names a missing file null (`resource_format_text.cpp:146-154`, `:288-289`). 'white' draws
   * the surfaces with no map, as Polygon2D, Line2D and a mesh do. 'nothing' draws nothing, as a
   * sprite does (`sprite_2d.cpp:159-161`).
   */
  withoutTexture: 'white' | 'nothing';
  /** The surfaces in draw order, or null to draw nothing and load no maps. Its children still draw. */
  surfaces: CanvasSurfaces | MaterialSurfaces<Input>;
  /** The texture's rect, which a canvas_item shader draws in place of the textured surfaces. */
  shaderRegion?: TextureRect;
  /** Whether Godot gives the item a command while it draws no surface, false when omitted. */
  hasUndrawnCommands?: boolean;
  pixelsRef?: RefObject<THREE.Group | null>;
  children?: ReactNode;
}

/** @canonical The draw of a Node2D canvas mesh drawer */
export function CanvasMeshBody<Input>({
  node,
  props,
  texture,
  withoutTexture,
  surfaces,
  shaderRegion,
  hasUndrawnCommands,
  pixelsRef,
  children,
}: CanvasMeshBodyProps<Input>) {
  const { canvasTexture, source, sampler, atlasCell, textureOwner, jobSlot } = texture[DRAWN_TEXTURE];
  const untextured = useMemo(() => untexturedOf(surfaces), [surfaces]);
  // A texture that is not here yet draws nothing, whatever the item draws with no image.
  const isArriving = texture.state === 'arriving';
  const permitsTextured = texture.state === 'ready' || (!isArriving && withoutTexture === 'white');
  const drawn = isArriving ? null : permitsTextured ? surfaces : untextured;
  const hasShaderRegion = shaderRegion !== undefined;
  // Kept per surfaces: a texture swap keeps the mesh arrays, so the slot keeps its draw.
  const meshLayout = useMemo(
    () => lazySurfaceCommands(hasShaderRegion ? untextured : drawn),
    [hasShaderRegion, untextured, drawn]
  );
  const shadedCommands = useCallback(
    () =>
      shadedCommandsOf({
        shaderRegion,
        meshLayout,
        source,
        atlasCell,
        canvasTexture,
        sampler,
        textureOwner,
        jobSlot,
      }),
    [shaderRegion, meshLayout, source, atlasCell, canvasTexture, sampler, textureOwner, jobSlot]
  );
  // Godot draws a cycle's viewports in tree order, each sampling the other's last frame
  // (`renderer_viewport.cpp:91-126`). The previewer cannot, so it shows the placeholder.
  const isCyclic = texture.state === 'cyclic';
  const isDrawn = !isCyclic && drawn !== null;
  return (
    <CanvasItem2D
      node={node}
      props={props}
      canvasTexture={surfaces === null ? undefined : canvasTexture}
      isDrawn={isDrawn}
      hasUndrawnCommands={hasUndrawnCommands}
      pixelsRef={pixelsRef}
      shadedCommands={isDrawn ? shadedCommands : null}
      body={({ tint, material, pixelMaterial }) => {
        if (isCyclic) return <MissingResourcePlaceholder shape="plane" name={node.name} />;
        if (!isDrawn) return null;
        return (
          <SurfaceDraw
            texture={texture}
            surfaces={drawn}
            material={material}
            tint={tint}
            pixelMaterial={pixelMaterial}
          />
        );
      }}
    >
      {children}
    </CanvasItem2D>
  );
}

interface DrawnSurfaces {
  map: THREE.Texture | null;
  tint: CanvasItemTint;
  pixelMaterial: CanvasItemPixelMaterial;
}

/** Only a mounted mesh needs a windowed view. The shader slot uploads its own sampler copies. */
function SurfaceDraw<Input>({
  texture,
  surfaces,
  material,
  ...drawn
}: Omit<DrawnSurfaces, 'map'> & {
  texture: CanvasMeshTexture;
  surfaces: readonly CanvasSurface[] | MaterialSurfaces<Input>;
  material: CanvasItemMaterialProperties | null;
}) {
  const { source, sampler, window, pixelRect } = texture[DRAWN_TEXTURE];
  const map = useWindowedCanvas2DTexture(source, sampler, window);
  useAnimatedPixelRect(map, pixelRect);
  if (source && !map) return null;
  return isMaterialSurfaces(surfaces) ? (
    <SurfacesOfMaterial surfaces={surfaces} material={material} map={map} {...drawn} />
  ) : (
    <SurfaceMeshes surfaces={surfaces} map={map} {...drawn} />
  );
}

function isMaterialSurfaces<Input>(
  surfaces: readonly CanvasSurface[] | MaterialSurfaces<Input>
): surfaces is MaterialSurfaces<Input> {
  return !Array.isArray(surfaces);
}

function SurfacesOfMaterial<Input>({
  surfaces: { input, useSurfaces },
  material,
  ...drawn
}: DrawnSurfaces & { surfaces: MaterialSurfaces<Input>; material: CanvasItemMaterialProperties | null }) {
  const surfaces = useSurfaces(input, material);
  return surfaces && <SurfaceMeshes surfaces={surfaces} {...drawn} />;
}

function SurfaceMeshes({ surfaces, ...drawn }: DrawnSurfaces & { surfaces: readonly CanvasSurface[] }) {
  // Keyed by place, so a rebuilt geometry keeps its mesh, and a skin bound to it stays bound.
  return surfaces.map((surface, i) => <SurfaceMesh key={i} surface={surface} {...drawn} />);
}

/** One surface: triangles, points or 1 px lines, by the primitive its geometry draws. */
function SurfaceMesh(drawn: DrawnSurfaces & { surface: CanvasSurface }) {
  return geometryPrimitive(drawn.surface.geometry) === 'lines' ? (
    <RectangularLinesMesh {...drawn} />
  ) : (
    <PrimitiveMesh {...drawn} />
  );
}

function RectangularLinesMesh({ surface, ...drawn }: DrawnSurfaces & { surface: CanvasSurface }) {
  const geometry = useRectangularLines(surface.geometry);
  return (
    <>
      {surface.isMoving && <LineQuadsFollow lines={surface.geometry} quads={geometry} />}
      <PrimitiveMesh
        surface={{ ...surface, geometry }}
        {...drawn}
        injections={LINE_INJECTIONS}
        onBeforeRender={writeLineViewport}
        raycast={LINES_RAYCAST}
      />
    </>
  );
}

const LINE_INJECTIONS = [RECTANGULAR_LINES];
const LINES_RAYCAST = lineQuadsRaycast('position');

interface PrimitiveMeshProps extends DrawnSurfaces {
  surface: CanvasSurface;
  injections?: CanvasSurfaceMaterialProps['injections'];
  onBeforeRender?: (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) => void;
  raycast?: THREE.Mesh['raycast'];
}

function PrimitiveMesh({
  surface,
  map,
  tint,
  pixelMaterial,
  injections,
  onBeforeRender,
  raycast,
}: PrimitiveMeshProps) {
  const { geometry, arrayColor, vertexColors = 'stored', position, scale, matrix, meshRef } = surface;
  const surfaceMap = surface.isUntextured ? null : map;
  const arrayColorOf = useArrayColorOf();
  const { color, opacity } = useMemo(
    () =>
      arrayColor
        ? { color: arrayColorOf(tint.own, arrayColor), opacity: tint.own.a * arrayColor.a }
        : { color: tint.color, opacity: tint.opacity },
    [arrayColor, arrayColorOf, tint]
  );
  const primitive = geometryPrimitive(geometry);
  const Draw = drawnTag(primitive);
  return (
    <Draw
      ref={meshRef}
      onBeforeRender={onBeforeRender}
      {...(raycast && { raycast })}
      {...(matrix ? { matrix, matrixAutoUpdate: false } : { position, scale })}
    >
      <primitive object={geometry} attach="geometry" />
      <CanvasSurfaceMaterial
        map={surfaceMap}
        color={color}
        opacity={opacity}
        vertexColors={geometry.hasAttribute('color') ? vertexColors : null}
        drawsPoints={primitive === 'points'}
        pixelMaterial={pixelMaterial}
        injections={injections}
      />
    </Draw>
  );
}

interface ShadedSources {
  textureOwner?: object;
  jobSlot?: object;
  shaderRegion: TextureRect | undefined;
  meshLayout: () => readonly CanvasShaderCommand[] | null;
  source: THREE.Texture | null;
  atlasCell: AtlasCell | undefined;
  canvasTexture: CanvasItemCommands['canvasTexture'];
  sampler: CanvasItemTextureSampler;
}

/** The rect or the surfaces a shader draws, with an AtlasTexture's whole atlas, as Godot binds it. */
function shadedCommandsOf({
  shaderRegion,
  meshLayout,
  source,
  atlasCell,
  ...sampled
}: ShadedSources): CanvasItemCommands | null {
  const texture = atlasCell ? atlasCell.sheet : source;
  const commands = shaderRegion
    ? [...shadedRect(shaderRegion, source, atlasCell), ...(meshLayout() ?? [])]
    : meshLayout();
  return commands ? { commands, texture, ...sampled } : null;
}

/** The commands of `surfaces`, built on the first ask and kept. Null: the template cannot draw them. */
function lazySurfaceCommands<Input>(
  surfaces: CanvasSurfaces | MaterialSurfaces<Input>
): () => readonly CanvasShaderCommand[] | null {
  let built: readonly CanvasShaderCommand[] | null | undefined;
  return () => (built === undefined ? (built = surfaceCommandsOf(surfaces)) : built);
}

/** The surfaces that draw Godot's white texture, which need no texture of the item's, or null for none. */
function untexturedOf<Input>(surfaces: CanvasSurfaces | MaterialSurfaces<Input>): CanvasSurfaces {
  if (!surfaces || isMaterialSurfaces(surfaces)) return null;
  const untextured = surfaces.filter((surface) => surface.isUntextured);
  return untextured.length > 0 ? untextured : null;
}

function surfaceCommandsOf<Input>(
  surfaces: CanvasSurfaces | MaterialSurfaces<Input>
): readonly CanvasShaderCommand[] | null {
  if (!surfaces) return null;
  return isMaterialSurfaces(surfaces) ? (surfaces.shadedCommands?.() ?? null) : surfaceCommands(surfaces);
}

/** A sprite's rect, none with no texture (`sprite_2d.cpp:159-161`) or a region wholly in the margin. */
function shadedRect(
  region: TextureRect,
  source: THREE.Texture | null,
  atlasCell: AtlasCell | undefined
): CanvasShaderCommand[] {
  if (!source) return [];
  const onAtlas =
    'wholeTexture' in region
      ? wholeTextureRect(region.wholeTexture, source, atlasCell)
      : atlasCell
        ? atlasRectRegion(region, atlasCell)
        : region;
  return onAtlas ? [{ kind: 'rect', region: onAtlas, modulate: WHITE }] : [];
}

// texture.cpp:64-69, atlas_texture.cpp:158-163
function wholeTextureRect(
  size: ImageSize,
  source: THREE.Texture,
  atlas: AtlasCell | undefined
): CanvasRectRegion {
  if (atlas) return atlasDraw(atlas);
  const sampled = imageSize(source.image) ?? size;
  return {
    rect: { x: 0, y: 0, w: size.width, h: size.height },
    source: { x: 0, y: 0, w: sampled.width, h: sampled.height },
    clipUv: false,
  };
}
