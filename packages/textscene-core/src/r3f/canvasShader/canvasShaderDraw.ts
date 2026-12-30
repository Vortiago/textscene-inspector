import * as THREE from 'three';
import type { Rgba } from '../../godot/math/math';
import {
  multiplyTransform2DInto,
  mutableTransform2D,
  TRANSFORM2D_IDENTITY,
  type MutableTransform2D,
} from '../../godot/math/transform2d';
import type { ShaderText } from '../../resources/materials/shadermaterial/types';
import type { samplerReferences } from '../shaderTextures/shaderTextures';
import { sameElements } from '../../utils/sameElements';
import { holdViewportAnisotropy, writeViewportAnisotropy } from '../viewportAnisotropy';
import {
  attributesGeometry,
  attributesObject,
  attributesVariant,
} from '../../shaders/canvas/canvasAttributes';
import { bindCanvasViewport } from '../../shaders/canvas/canvasBindings';
import { compileCanvas, type CanvasCompile } from '../../shaders/canvas/compileCanvas';
import {
  instanceUniformsWord,
  modulatedInto,
  NO_INSTANCE_UNIFORMS,
  writeBatchRecords,
  writeBatchWorld,
  WHITE,
  type CanvasItemDraw,
  type InstanceRecord,
} from '../../shaders/canvas/canvasInstance';
import {
  bindCanvasLightsEachDraw,
  clearLightBits,
  itemLightBitsInto,
  mutableItemLightBits,
  NO_ITEM_LIGHTS,
  sameLightBits,
  writeDrawLights,
  type CanvasLightsFrame,
  type ItemLightBits,
} from '../../shaders/canvas/canvasLights';
import {
  emptyQuadBatchGeometry,
  mutableCanvasRect,
  writeRectInstance,
  type MutableCanvasRectCommand,
} from '../../shaders/canvas/canvasRect';
import {
  canvasMapState,
  CanvasTextureBinding,
  canvasTextureCopies,
  DEFAULT_CANVAS_MAPS,
  type CanvasMaps,
  type CanvasTextureState,
  type TexelSize,
} from '../../shaders/canvas/canvasTexture';
import {
  specialiseCanvasDraw,
  type CanvasDraw,
  type CanvasItemOptions,
  type CanvasVariant,
  type TranspiledCanvasItem,
} from '../../shaders/canvas/transpileCanvas';
import { unDrawnMessage } from '../../shaders/fault/shaderRefusal';
import { GLOBAL_SHADER_UNIFORMS_RELEASE } from '../../shaders/uniforms/globalShaderUniforms';
import type { InstanceSlots } from '../../shaders/uniforms/instanceSlots';
import { releasedOnUnmount } from '../sharedTexture';
import type { ProjectSampling } from '../../shaders/uniforms/samplerState';
import type { NodeFrame } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import { warnOnce } from '../../utils/warnOnce';
import { decalAtlasTexture } from '../../nodes/3d/decal/decalAtlas';
import type { CanvasLightRows } from '../lighting2d/lightRows';
import { drawnCanvasTransformInto } from '../canvasItemPixels';
import { refreshWorld } from '../worldMatrixFrame';
import { boundAgain, boundByItem, writeRectRun, type CanvasShaderCommand } from './canvasCommands';
import { HOLD_TEXTURE, type HoldableTexture } from '../../resources/textures/textureHold';
import { canvasFrameOf } from '../canvasFrame';
import {
  canvasDataOf,
  type CanvasSettings,
  type CanvasData,
  type CanvasItemFrame,
} from './canvasFrameBlocks';
import { canvasLightsOf, nextCanvasLightsOf } from './canvasFrameLights';
import { SHADOW_ATLAS_KIT } from '../../shaders/canvas/shadowAtlasKit';
import type { CanvasSdfRead } from '../../shaders/canvas/sdfShape';
import { CanvasSdf } from '../../shaders/canvas/canvasSdf';
import type { BatchMemberDraw } from './batching/batchMember';
import { joinBatches } from './batching/canvasBatching';
import { CANVAS_DATA_INSTANCE_NAME } from '../../godot/rendering/canvasRenderer';
import { hasChangingBacking } from '../../shaders/uniforms/changingBacking';
import type { ImageSize } from '../../resources/formats/image/imagePixels';
import { boundSamplerTextures, type SamplerValue } from '../../shaders/uniforms/samplerUniform';
import { keepProgramsCompiled } from '../keptPrograms/keptPrograms';
import { CANVAS_GROUP, CLIP_CHILDREN, DEFAULT_SHADER } from './defaultShaders';

export { setMaterialParameters } from '../../shaders/uniforms/materialParameters';
export { nodeInstanceUniformsOf } from '../../shaders/uniforms/nodeInstanceUniforms';
export { globalParametersOf } from '../../shaders/uniforms/projectGlobals';

/** The SDF pass a reader hands its canvas's `TemplateSdf`, built only once a shader calls `texture_sdf`. */
export const newCanvasSdf = (): CanvasSdf => new CanvasSdf();

/** A canvas_item shader transpiled for one item, or why the item draws Godot's default canvas shader. */
export type CanvasShader =
  (Extract<CanvasCompile, { readonly item: unknown }> & { dispose(): void }) | { readonly refusal: string };

// The draw can survive a reparse. Its sampler slots must read the new resource tables.
export function canvasShaderInputs(
  { code, file, parameters, textures }: ShaderText,
  { elementsOf, samplerOwner }: typeof samplerReferences
) {
  const samplers = Object.fromEntries(
    Object.entries(textures).map(([name, reference]) => [
      name,
      elementsOf(name, reference).map(([key, ref]) => (ref ? [key, ...samplerOwner(ref)] : [key, null])),
    ])
  );
  return { code, file, parameters, samplers };
}

type Samplers = Readonly<Record<string, SamplerValue>>;

export function sameCanvasSamplers(a: Samplers, b: Samplers): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => {
      const x = a[key];
      const y = b[key];
      return x === y || (Array.isArray(x) && Array.isArray(y) && sameElements(x, y));
    })
  );
}

const BUILT_IN_SHADERS = new Set([DEFAULT_SHADER, CANVAS_GROUP, CLIP_CHILDREN].map(({ code }) => code));

/** Written only by `canvasShaderOf`: items of Godot's own canvas shaders, whose programs stay. */
const builtInItems = new WeakSet<TranspiledCanvasItem>();

/** The material of `shader` for an item of a previewer 2D frame, whose GL row 0 is Godot's top row. */
export function canvasShaderOf(
  shader: Pick<ShaderText, 'code' | 'file'>,
  options: CanvasItemOptions
): CanvasShader {
  const compile = compileCanvas(shader.code, { ...options, file: shader.file, rows: 'godot' });
  if ('item' in compile) {
    if (BUILT_IN_SHADERS.has(shader.code)) builtInItems.add(compile.item);
    releasedOnUnmount(GLOBAL_SHADER_UNIFORMS_RELEASE);
    return { ...compile, dispose: () => disposeCanvasShader(compile.item) };
  }
  return { refusal: `[material] ${unDrawnMessage(compile, 'canvas_item', 'canvas shader')}` };
}

type BoundFault = NonNullable<CanvasDraw['material']['onTranslatorFault']>;

/** Each item's drawn materials, written by `listedDraw`, and its warning, by `warnOnTranslatorFault`. */
const drawnOf = perObject((_item: TranspiledCanvasItem) => ({
  draws: new Set<CanvasDraw>(),
  warning: null as BoundFault | null,
}));

function listedDraw(item: TranspiledCanvasItem, draw: CanvasDraw): CanvasDraw {
  const drawn = drawnOf(item);
  drawn.draws.add(draw);
  if (drawn.warning) draw.material.onTranslatorFault = drawn.warning;
  return draw;
}

/** Frees the materials and parameters of every variant this item drew. */
export function disposeCanvasShader(item: TranspiledCanvasItem): void {
  for (const draw of drawnOf(item).draws) draw.material.dispose();
  for (const parameter of item.parameters.values()) parameter.dispose?.();
}

/** Warns once for `shader` when the GPU refuses a program of any variant its item draws. */
export function warnOnTranslatorFault(shader: ShaderText, item: TranspiledCanvasItem): void {
  const warning: BoundFault = (fault) =>
    warnOnce(
      shader,
      'translator fault',
      `[material] The previewer failed to draw this canvas_item shader: ${fault.message}`
    );
  const drawn = drawnOf(item);
  drawn.warning = warning;
  for (const draw of drawn.draws) draw.material.onTranslatorFault = warning;
}

/** What an item's draws bind for as long as they live: its CanvasTexture's maps and its sampler state. */
export interface ItemSampling {
  readonly maps: CanvasMaps;
  readonly textureState: CanvasTextureState;
  readonly sampling: ProjectSampling;
  /** The Godot material, one object for the items that share it: their rects may draw in one batch. */
  readonly material?: { readonly current: ShaderText };
  /** The SDF of the item's canvas. */
  readonly sdf: CanvasSdfRead;
  /** `snap_2d_vertices_to_pixel` of the item's viewport. */
  readonly snapsVerticesToPixel: boolean;
}

/** What the records and the frame's block read, which an animation may change each frame. */
export interface ItemColors {
  /** `Item::final_modulate`: the modulate chain times `self_modulate`, in sRGB. */
  readonly finalModulate: Rgba;
  /** The CanvasModulate colour of the item's canvas, white with none. */
  readonly canvasModulate: Rgba;
}

/** The cap rewrites `lights` and `shadowMasked` in the frame it lists them. */
export interface ItemLighting {
  readonly rows: CanvasLightRows;
  readonly layer: number;
  /** The positional lights in Godot's loop order, which each render maps to indices of `light_array`. */
  readonly lights: readonly number[];
  /** The lights of `lights` whose `shadow_item_cull_mask` meets the item's `light_mask`. */
  readonly shadowMasked: ReadonlySet<number>;
}

/** A translated item's draw: its three object, and the record writer the frame runs before the draw. */
export interface CanvasShaderDraw {
  readonly object: THREE.Object3D;
  readonly source?: THREE.Texture;
  /** Binds `texture` (Godot's white default for null) and draws `commands` with the last colours. */
  readonly setSource: (texture: HoldableTexture | null, commands: readonly CanvasShaderCommand[]) => void;
  /** Draws `commands`, of the layout's shape, over the texture bound last. */
  readonly setCommands: (commands: readonly CanvasShaderCommand[]) => void;
  /** Orders the batches from `renderOrder` `firstOrder` on, inside the canvas item's group. */
  readonly setFirstOrder: (firstOrder: number) => void;
  /** Writes the records and the colours the next frames read, with no new geometry. */
  readonly setColors: (colors: ItemColors) => void;
  /** Draws the lit variant of each program with `lighting`, or the unlit one for null. */
  readonly setLighting: (lighting: ItemLighting | null) => void;
  /** Writes `uniforms`' location in each record, and again whenever it moves. */
  readonly setInstanceUniforms: (uniforms: InstanceSlots) => void;
  readonly writeRecords: () => void;
  /** Hands each mesh's object to its command's receiver, and returns the step that takes them back. */
  readonly handOver: () => () => void;
  readonly dispose: () => void;
}

/** One batch of an item's draw, which Godot starts for a run of rects or for each mesh (`:2406, :2764`). */
interface Batch {
  readonly object: THREE.Object3D;
  readonly count: number;
  readonly setRun: (commands: readonly CanvasShaderCommand[], first: number) => void;
  readonly writeColors: (item: CanvasItemDraw) => void;
  readonly writeWorld: (world: MutableTransform2D) => void;
  /** Bounds the batch again when its instances have moved in place since the last bound. */
  readonly rebound?: () => void;
  readonly handOver: () => () => void;
  readonly dispose: () => void;
}

/** One draw of a variant, with the texel size of the texture it binds, which its records read. */
interface BoundVariant {
  readonly draw: CanvasDraw;
  readonly binding: CanvasTextureBinding;
  /** Whether it binds Godot's white texture and default maps, not the item's. */
  readonly isUntextured: boolean;
  texelSize: TexelSize | undefined;
}

/** The bound draw of a variant: the item's texture, or Godot's white one for an untextured command. */
type VariantOf = (variant: CanvasVariant, isUntextured?: boolean) => BoundVariant;

/** Separate the cold stage links while a sheet uploads. A source swap keeps its existing draws. */
export function canvasLinkSteps(
  shader: Extract<CanvasShader, { item: unknown }>,
  layout: readonly CanvasShaderCommand[]
): readonly (() => void)[] {
  if (drawnOf(shader.item).draws.size) return [];
  const variants = new Set<CanvasVariant>();
  for (const command of layout)
    variants.add(command.kind === 'rect' ? 'quad' : attributesVariant(command.arrays.primitive));
  return [...variants].flatMap((variant) => [
    () => shader.prepare(variant, 'vertex'),
    () => shader.prepare(variant, 'fragment'),
  ]);
}

/** Hold the same views the draw will bind, even when its stages are still linking. */
export function holdCanvasViews(
  item: TranspiledCanvasItem,
  { maps, sampling, textureState }: ItemSampling,
  layout: readonly CanvasShaderCommand[],
  diffuse: THREE.Texture | null,
  tiled: readonly THREE.Texture[]
) {
  const textures = new Set(boundSamplerTextures(item.parameters));
  const textured = layout.some((command) => command.kind === 'rect' || !command.isUntextured);
  const color =
    textured && diffuse && tiled.includes(diffuse) ? canvasTextureCopies(sampling, textureState) : null;
  if (color && diffuse) textures.add(color.copyOf(diffuse));
  const raw =
    textured && (maps.normal || maps.specular)
      ? canvasTextureCopies(sampling, canvasMapState(textureState))
      : null;
  if (raw) {
    for (const map of [maps.normal, maps.specular])
      if (map && tiled.includes(map)) textures.add(raw.copyOf(map));
  }
  return {
    textures: [...textures],
    release() {
      color?.release([]);
      raw?.release([]);
    },
  };
}

/**
 * An item's draw through Godot's canvas template, with the batches of `layout`.
 * @notPerFrame the slot builds a draw once for each layout, and the closures it returns run each frame
 */
export function canvasShaderDraw(
  gl: THREE.WebGLRenderer,
  item: TranspiledCanvasItem,
  bound: ItemSampling,
  layout: readonly CanvasShaderCommand[]
): CanvasShaderDraw {
  // An Object3D, not a Group: three takes the group order from the nearest Group, the canvas item's key.
  const object = new THREE.Object3D();
  const usesLinearColors = bound.textureState.usesLinearColors ?? false;
  const { snapsVerticesToPixel } = bound;
  const canvas = { canvasModulate: WHITE, usesLinearColors, snapsVerticesToPixel };
  const byDraw = new Map<CanvasDraw, BoundVariant>();
  // Keep the variants by index for source and lighting updates.
  const variants: BoundVariant[] = [];
  const mapsOf = ({ isUntextured }: BoundVariant) => (isUntextured ? DEFAULT_CANVAS_MAPS : bound.maps);
  const variantOf: VariantOf = (variant, isUntextured = false) => {
    const draw = isUntextured ? item.untexturedDraw(variant) : item.draw(variant);
    const held = byDraw.get(draw);
    if (held) return held;
    if (builtInItems.has(item)) keepProgramsCompiled(gl, draw.material);
    const binding = new CanvasTextureBinding(listedDraw(item, draw), bound.sampling);
    const made: BoundVariant = { draw, binding, isUntextured, texelSize: undefined };
    made.texelSize = binding.bind(undefined, bound.textureState, mapsOf(made));
    bindFrameEachDraw(gl, draw, canvas, bound.sdf);
    byDraw.set(draw, made);
    variants.push(made);
    return made;
  };
  // Written by `setLighting`, and read by the next record write, which runs before the render.
  let lighting: ItemLighting | null = null;
  const join = (member: BatchMemberDraw) =>
    joinBatches(gl, {
      ...member,
      get material() {
        return bound.material?.current ?? item;
      },
      canvas,
      lighting: () => lighting,
    });
  const batches = commandRuns(layout).map((run) =>
    run.kind === 'rect' ? rectBatch(variantOf('quad'), run.commands, join) : meshBatch(variantOf, run.command)
  );
  for (const batch of batches) object.add(batch.object);
  const samplers = samplerHolds(gl);
  // Written by `setSource`, and bound again by `setLighting`: the lit stages read the light atlas too.
  let source: THREE.Texture | undefined;
  let releaseSource: (() => void) | undefined;
  // Written by the first `setSource`.
  let releaseMaps: (() => void) | undefined;
  let isLit = false;
  // A proxy can resize without a version change. An ordinary image can resize on its next upload.
  let changingBacking = false;
  let sourceVersion = 0;
  let boundWidth = 0;
  let boundHeight = 0;
  const bindSource = () => {
    const lightAtlas = isLit ? decalAtlasTexture() : null;
    for (let i = 0; i < variants.length; i++) {
      const variant = variants[i]!;
      const texture = variant.isUntextured ? undefined : source;
      variant.texelSize = variant.binding.bind(texture, bound.textureState, mapsOf(variant), lightAtlas);
    }
    changingBacking = !!source && hasChangingBacking(source);
    sourceVersion = source?.version ?? 0;
    const image = source?.image as ImageSize | null | undefined;
    boundWidth = image?.width ?? 0;
    boundHeight = image?.height ?? 0;
    samplers.update(variants);
  };
  /** @perFrame */
  const hasSourceResized = () => {
    if (!source || (!changingBacking && sourceVersion === source.version)) return false;
    sourceVersion = source.version;
    const image = source.image as ImageSize | null;
    return !!image && (image.width !== boundWidth || image.height !== boundHeight);
  };
  const world = mutableTransform2D();
  const itemDraw = { transform: world, finalModulate: WHITE, usesLinearColors, instanceUniformsLocation: -1 };
  // Written by `setColors`, and read again by `setSource`: new rects or texel sizes need new records.
  let finalModulate: Rgba | null = null;
  let lightsFrame: CanvasLightsFrame | null = null;
  // The lists the bits were last filled from. Undefined forces a first write.
  let lightsOrdinals: readonly number[] | null | undefined = undefined;
  let lightsMasked: ReadonlySet<number> | null = null;
  // A new frame's light array moves the indices, so the bits are filled in place and kept until they change.
  const lightBits = mutableItemLightBits();
  let writtenLights: ItemLightBits | undefined;
  // Written by `setInstanceUniforms`, and read by each record write.
  let instanceUniforms: InstanceSlots | null = null;
  const writeColors = () => {
    if (!finalModulate) return;
    drawnCanvasTransformInto(world, object);
    itemDraw.finalModulate = finalModulate;
    for (let index = 0; index < batches.length; index++) batches[index]!.writeColors(itemDraw);
  };
  // Godot allocates every queued item's slots at the draw (renderer_canvas_cull.cpp:2517).
  const writeInstanceUniformsLocation = () => {
    const location = instanceUniforms?.location ?? -1;
    if (location === itemDraw.instanceUniformsLocation) return;
    itemDraw.instanceUniformsLocation = location;
    writeColors();
  };
  const writeLights = () => {
    const frame = lighting && nextCanvasLightsOf(gl, object, lighting.rows, lighting.layer);
    const ordinals = lighting?.lights ?? null;
    const masked = lighting?.shadowMasked ?? null;
    if (frame === lightsFrame && ordinals === lightsOrdinals && masked === lightsMasked) return;
    lightsFrame = frame;
    lightsOrdinals = ordinals;
    lightsMasked = masked;
    if (frame && lighting) itemLightBitsInto(lightBits, frame, lighting.lights, lighting.shadowMasked);
    else clearLightBits(lightBits);
    if (writtenLights && sameLightBits(lightBits, writtenLights)) return;
    writtenLights =
      lightBits.flags === 0 ? NO_ITEM_LIGHTS : { flags: lightBits.flags, lights: [...lightBits.lights] };
    for (let index = 0; index < variants.length; index++)
      writeDrawLights(variants[index]!.draw, writtenLights);
  };
  // Written by `setCommands`: a resized source writes its rects again.
  let shownCommands: readonly CanvasShaderCommand[] = layout;
  /** @perFrame */
  const setCommands = (commands: readonly CanvasShaderCommand[]) => {
    shownCommands = commands;
    // CanvasShaderSlot builds new batches whenever the command layout changes.
    let first = 0;
    for (let index = 0; index < batches.length; index++) {
      const batch = batches[index]!;
      batch.setRun(commands, first);
      first += batch.count;
    }
    writeColors();
  };
  return {
    object,
    get source() {
      return source;
    },
    setSource: (texture, commands) => {
      const next = texture ?? undefined;
      if (source !== next) {
        releaseSource?.();
        source = next;
        releaseSource = next?.[HOLD_TEXTURE]?.();
      }
      releaseMaps ??= holdMaps(bound.maps);
      bindSource();
      setCommands(commands);
    },
    setCommands,
    setFirstOrder: (firstOrder) =>
      // Godot draws an item's batches in command order: three compares this order inside the item's group.
      batches.forEach((batch, order) => (batch.object.renderOrder = firstOrder + order)),
    setColors: (colors) => {
      canvas.canvasModulate = colors.canvasModulate;
      finalModulate = colors.finalModulate;
      writeColors();
    },
    setLighting: (next) => {
      for (let index = 0; index < variants.length; index++) lightDraw(gl, variants[index]!.draw, next);
      // A lit draw asks its pass for the shadow atlas, which the pass draws only while one reads it.
      lighting?.rows.shadows.removeLitDraw(object);
      next?.rows.shadows.addLitDraw(object, SHADOW_ATLAS_KIT);
      lighting = next;
      const wasLit = isLit;
      isLit = next !== null;
      if (isLit !== wasLit) bindSource();
    },
    setInstanceUniforms: (uniforms) => {
      instanceUniforms = uniforms;
    },
    writeRecords: () => {
      if (hasSourceResized()) {
        bindSource();
        setCommands(shownCommands);
      }
      writeLights();
      writeInstanceUniformsLocation();
      refreshWorld(object);
      drawnCanvasTransformInto(world, object);
      for (let index = 0; index < batches.length; index++) {
        const batch = batches[index]!;
        batch.writeWorld(world);
        batch.rebound?.();
      }
    },
    handOver: () => {
      const takeBacks = batches.map((batch) => batch.handOver());
      return () => takeBacks.forEach((takeBack) => takeBack());
    },
    dispose: () => {
      lighting?.rows.shadows.removeLitDraw(object);
      samplers.dispose();
      for (const batch of batches) batch.dispose();
      for (const { binding } of variants) binding.dispose();
      releaseSource?.();
      releaseMaps?.();
    },
  };
}

/** Holds the maps of a draw, which can outlast the item's use of them, until the returned release. */
function holdMaps({ normal, specular }: CanvasMaps): () => void {
  const releases = [normal, specular].map((map: HoldableTexture | null) => map?.[HOLD_TEXTURE]?.());
  return () => releases.forEach((release) => release?.());
}

interface SamplerHold {
  readonly release: () => void;
  used: boolean;
}

/** One upload hook per texture in this draw, shared by its variants and retained across resizes. */
function samplerHolds(gl: THREE.WebGLRenderer) {
  const held = new Map<THREE.Texture, SamplerHold>();
  const finish = (hold: SamplerHold, texture: THREE.Texture) => {
    if (hold.used) {
      hold.used = false;
      return;
    }
    held.delete(texture);
    hold.release();
  };
  return {
    update(variants: readonly BoundVariant[]) {
      for (let i = 0; i < variants.length; i++) {
        const textures = variants[i]!.binding.boundTextures;
        for (let j = 0; j < textures.length; j++) {
          const texture = textures[j]!;
          const hold = held.get(texture);
          if (!hold) held.set(texture, { release: holdViewportAnisotropy(gl, texture), used: true });
          else if (!hold.used) {
            // The same texture can have new GPU storage or a different filter.
            writeViewportAnisotropy(gl, texture);
            hold.used = true;
          }
        }
      }
      // Acquire every new hold before releasing a texture that moved to another slot.
      held.forEach(finish);
    },
    dispose() {
      held.forEach((hold) => hold.release());
      held.clear();
    },
  };
}

type RectCommand = Extract<CanvasShaderCommand, { kind: 'rect' }>;

type MeshCommand = Exclude<CanvasShaderCommand, RectCommand>;

type CommandRun =
  | { readonly kind: 'rect'; readonly commands: readonly RectCommand[] }
  | { readonly kind: 'mesh'; readonly command: MeshCommand };

/**
 * Consecutive rects as one batch, and each mesh as its own (`renderer_canvas_render_rd.cpp:2406, 2743`).
 * @notPerFrame a draw splits its layout once when creating the batches
 */
function commandRuns(commands: readonly CanvasShaderCommand[]): CommandRun[] {
  const runs: CommandRun[] = [];
  let rects: RectCommand[] | null = null;
  for (let index = 0; index < commands.length; index++) {
    const command = commands[index]!;
    if (command.kind !== 'rect') {
      runs.push({ kind: 'mesh', command });
      rects = null;
    } else if (rects) rects.push(command);
    else runs.push({ kind: 'rect', commands: (rects = [command]) });
  }
  return runs;
}

const NOTHING_TO_TAKE_BACK = () => {};

/** Joins `member` to Godot's batching, and answers the step that takes it out. */
type JoinBatches = (member: BatchMemberDraw) => () => void;

function rectBatch(variant: BoundVariant, layout: readonly RectCommand[], join: JoinBatches): Batch {
  const count = layout.length;
  const geometry = emptyQuadBatchGeometry(count);
  const object = new THREE.Mesh(geometry, variant.draw.material);
  const leave = join({ object, draw: variant.draw });
  const records: RectRecords = {
    regions: Array.from({ length: count }, mutableCanvasRect),
    modulation: { ...WHITE },
    variant,
    item: NO_ITEM,
  };
  // Bounded by the layout until the first source, so a clip group reads the rects at once.
  boundByItem(object, layout, records.regions);
  return {
    object,
    count,
    /** @perFrame */
    setRun: (commands, first) => writeRectRun(geometry, records.regions, commands, first),
    /** @perFrame */
    writeColors: (item) => {
      records.item = item;
      writeBatchRecords(geometry, item, records.regions.length, writeRectRecord, records);
    },
    /** @perFrame */
    writeWorld: (world) => writeBatchWorld(geometry, 'all', world),
    handOver: () => NOTHING_TO_TAKE_BACK,
    dispose: () => {
      leave();
      geometry.dispose();
    },
  };
}

/** What `writeRectRecord` reads for a batch: the rect regions, the variant and the item being written. */
interface RectRecords {
  readonly regions: readonly MutableCanvasRectCommand[];
  readonly modulation: Rgba;
  readonly variant: BoundVariant;
  item: CanvasItemDraw;
}

const NO_ITEM: CanvasItemDraw = { transform: TRANSFORM2D_IDENTITY, finalModulate: WHITE };

/** @perFrame */
function writeRectRecord(
  record: InstanceRecord,
  index: number,
  { regions, variant, item, modulation }: RectRecords
): void {
  writeRectInstance(record, regions[index]!, item, variant.texelSize, modulation);
}

function meshBatch(variantOf: VariantOf, command: MeshCommand): Batch {
  const { arrays, transform = TRANSFORM2D_IDENTITY, meshRef, isUntextured } = command;
  const { draw } = variantOf(attributesVariant(arrays.primitive), isUntextured);
  const geometry = attributesGeometry(arrays, draw);
  // Written in place by this batch, and read by the attributes draw before each draw.
  const constants = {
    world: mutableTransform2D(),
    modulation: { ...WHITE },
    instances: command.kind === 'multimesh' ? command.instances : undefined,
    instanceUniforms: NO_INSTANCE_UNIFORMS,
  };
  const object = attributesObject(draw, geometry, arrays.primitive, constants);
  boundByItem(object, [command]);
  // Written by `setRun` and `rebound`: the command last bounded, and the version of its instances then.
  let bounded = command;
  let boundedVersion = instancesVersion(command);
  return {
    object,
    count: 1,
    // The layout holds the mesh's arrays and instance count, so only the instance buffer can change.
    /** @perFrame */
    setRun: (commands, first) => {
      const next = commands[first]!;
      if (next.kind !== 'multimesh') return;
      constants.instances = next.instances;
      bounded = next;
      boundedVersion = instancesVersion(next);
      boundAgain(object.geometry, next);
    },
    /** @perFrame */
    rebound: () => {
      const version = instancesVersion(bounded);
      if (version === boundedVersion) return;
      boundedVersion = version;
      boundAgain(object.geometry, bounded);
    },
    // `canvas_item_add_mesh`'s white modulate times the item's (`renderer_canvas_render_rd.cpp:2764-2855`).
    /** @perFrame */
    writeColors: (item) => {
      modulatedInto(constants.modulation, WHITE, item);
      constants.instanceUniforms = instanceUniformsWord(item);
    },
    /** @perFrame */
    writeWorld: (world) => multiplyTransform2DInto(constants.world, world, transform),
    handOver: () => {
      if (!meshRef) return NOTHING_TO_TAKE_BACK;
      return meshRef(object) ?? (() => meshRef(null));
    },
    dispose: () => {
      geometry.dispose();
      // An emulated points or a multimesh draw holds geometry of its own beside the arrays.
      if (object.geometry !== geometry) object.geometry.dispose();
    },
  };
}

/** @perFrame */
function instancesVersion(command: CanvasShaderCommand): number | undefined {
  return command.kind === 'multimesh' ? command.instances.version : undefined;
}

/** The canvas of the item's latest build of each draw, which the hook `bindFrameEachDraw` adds once reads. */
const frameCanvasOf = perObject((_draw: CanvasDraw) => ({
  current: null as { gl: THREE.WebGLRenderer; canvas: CanvasSettings; sdf: CanvasSdfRead } | null,
}));

/**
 * Binds the block of the canvas each draw of `draw` lands in, written once for all its items.
 * @notPerFrame it hooks a draw once, when the draw is first bound, and returns early after that
 */
function bindFrameEachDraw(
  gl: THREE.WebGLRenderer,
  draw: CanvasDraw,
  canvas: CanvasSettings,
  sdf: CanvasSdfRead
): void {
  const held = frameCanvasOf(draw);
  const isHooked = held.current !== null;
  held.current = { gl, canvas, sdf };
  // A draw outlives a build: each relayout of the item builds again on the same draw.
  if (isHooked) return;
  const layout = draw.blocks.get(CANVAS_DATA_INSTANCE_NAME);
  const sdfTexture = draw.textures.get('sdf_texture');
  // The program's own zero texture while the canvas draws no SDF (`texture_storage.cpp:4127-4142`).
  const noSdf = sdfTexture?.value ?? null;
  let data: CanvasData | null = null;
  draw.drawHooks.add((frame) => {
    const { gl: renderer, canvas: settings, sdf } = held.current!;
    const drawn = itemFrameOf(frame);
    const lit = lightingOf(draw).current;
    const lights = lit && canvasLightsOf(renderer, drawn, lit.rows, lit.layer);
    data = canvasDataOf(renderer, drawn, settings, lights, sdf.oversize);
    bindCanvasViewport(draw, data.block);
  });
  if (!layout) return;
  // At the bind, as the shadow atlas binds: a texture node that updated before the hook keeps the old SDF.
  layout.readEachDraw(() => {
    if (sdfTexture && noSdf) sdfTexture.value = held.current!.sdf.texture ?? noSdf;
    return data && data.wordsIn(layout);
  });
}

/** Written only by `itemFrameOf`, once a draw. Keyed on the object, so a closed scene can be collected. */
const lastDrawOf = perObject((object: THREE.Object3D) => ({
  frame: null as NodeFrame | null,
  renderId: Number.NaN,
  drawn: {
    frameId: Number.NaN,
    object,
    camera: null as unknown as THREE.Camera,
    canvas: null,
  } as MutableItemFrame,
}));

/** Rewritten by each draw of its object: readers compare its fields, never its identity. */
type MutableItemFrame = { -readonly [Key in keyof CanvasItemFrame]: CanvasItemFrame[Key] };

/**
 * The item frame the hooks of one draw share, with one canvas lookup: three counts a render a draw.
 * @perFrame
 */
function itemFrameOf(frame: NodeFrame): CanvasItemFrame {
  const { frameId, renderId, object, camera } = frame;
  const last = lastDrawOf(object!);
  // The frame too: each renderer counts its own render ids.
  const { drawn } = last;
  if (last.frame === frame && last.renderId === renderId) return drawn;
  last.frame = frame;
  last.renderId = renderId;
  drawn.frameId = frameId;
  drawn.camera = camera!;
  drawn.canvas = canvasFrameOf(object!);
  return drawn;
}

/** Each draw's lighting, which the light rows writer that `lightDraw` hooks once reads before each draw. */
const lightingOf = perObject((_draw: CanvasDraw) => ({
  current: null as ItemLighting | null,
  isHooked: false,
}));

/** Specialises `draw` for `lighting`, and writes its light rows before each draw while it is lit. */
function lightDraw(gl: THREE.WebGLRenderer, draw: CanvasDraw, lighting: ItemLighting | null): void {
  specialiseCanvasDraw(draw, { useLighting: lighting !== null });
  const held = lightingOf(draw);
  held.current = lighting;
  // After the lit stages: they declare `light_array`, and a draw's layouts each build a draw of it.
  if (!lighting || held.isHooked) return;
  held.isHooked = true;
  bindCanvasLightsEachDraw(draw, (frame) => {
    const lit = held.current;
    return lit && canvasLightsOf(gl, itemFrameOf(frame), lit.rows, lit.layer, draw);
  });
}
