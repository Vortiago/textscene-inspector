import { useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import { perObject } from '@textscene/utils/perObject';
import type { Rgba } from '../../godot/math/math';
import { rect2MergeInto, rect2SetInto, ZERO_RECT, type Rect2 } from '../../godot/math/rect2';
import type { Vector2 } from '../../godot/math/vector';
import { tileAnimationEnds, tileAnimationOffset, tileFrameAt } from '../../godot/scene/tileAnimation';
import { TileAnimationMode } from '../../godot/scene/tileSet';
import { variant } from '../../godot/variant/value/variant';
import { variantHash } from '../../godot/variant/variantHash';
import type { ShaderText } from '../../resources/materials/shadermaterial/types';
import { atlasAtSize } from '../../resources/tileset/decode';
import { cellsInAtlasGrid, type DrawableCell } from '../../resources/tileset/drawableCell';
import { mapToLocalPx } from '../../resources/tileset/tilePlacement';
import type { AtlasSourceModel } from '../../resources/tileset/types';
import { WHITE } from '../../shaders/canvas/canvasInstance';
import { mutableCanvasRect, textureRectRegionInto } from '../../shaders/canvas/canvasRect';
import { useCanvasItemTextureSampledBy } from '../canvasItemTexture';
import type { CanvasItemTextureSampler } from '../canvasItemTextureSampler';
import { useNodePath } from '../contexts/NodePathContext';
import { canvasShaderTime } from '../shaderTime/canvasShaderTime';
import { useRecordWriter } from '../world2D/canvasFrameSequence';
import type { AtlasCell } from '../../resources/useTexture2D';
import { atlasRectRegion, type CanvasShaderCommand } from './canvasCommands';
import type { CanvasShaderDraw } from './canvasShaderDraw';
import { CanvasShaderSlot } from './CanvasShaderSlot';
import { useRuntimeAtlasTexture } from './paddedAtlasTexture';
import { tileFrameRegions, tileRectCommands, type TileSetDraw } from './tileCommands';

interface TileShaderRunProps {
  shader: ShaderText;
  source: AtlasSourceModel;
  cells: readonly DrawableCell[];
  tileSet: TileSetDraw;
  layerPath?: string;
  /** `Item::final_modulate` of the tile item, in sRGB. */
  finalModulate: Rgba;
  sampler: CanvasItemTextureSampler;
  renderOrder: number;
  /** `canvas_items_position` of the run's quadrant, where its canvas item sits in the layer. */
  itemOrigin: Vector2;
}

export function TileShaderRun({
  shader,
  source,
  cells,
  tileSet,
  layerPath: rowLayerPath,
  finalModulate,
  sampler,
  renderOrder,
  itemOrigin,
}: TileShaderRunProps) {
  // Padding copies `get_image()`, the cell of an outer CanvasTexture.
  const drawn = useCanvasItemTextureSampledBy(sampler, source.texture, {
    // tile_set.cpp:5625,5702
    readsImage: source.usesTexturePadding,
  });
  const sheet = drawn.size ? atlasAtSize(source, drawn.size) : source;
  const { texture: runtimeAtlas, drawKey } = useRuntimeAtlasTexture(drawn, sheet);
  const isUnreadable = runtimeAtlas === 'unreadable';
  // An unpadded AtlasTexture draws its region from its whole atlas (`atlas_texture.cpp:180-191`).
  const atlasCell = source.usesTexturePadding ? undefined : drawn.atlasCell;
  const { x: originX, y: originY } = itemOrigin;
  const path = useNodePath();
  const layerPath = rowLayerPath ?? path ?? '';
  const clock = canvasShaderTime(useThree((state) => state.gl));
  const drawRef = useRef<CanvasShaderDraw | null>(null);
  // tile_map_layer.cpp:2676-2677
  const canDraw = !!source.texture && !drawn.missing && !!drawn.texture && runtimeAtlas !== 'building';
  const run = useMemo(() => {
    // tile_set.cpp:4729-4745
    if (!canDraw || !drawn.size) return null;
    const placed = cellsInAtlasGrid(cells, source, drawn.size);
    const sampled = isUnreadable ? placed.map(withoutPadding) : placed;
    return tileRun(sampled, tileSet, { x: originX, y: originY }, atlasCell, layerPath);
  }, [canDraw, cells, source, drawn.size, isUnreadable, atlasCell, tileSet, originX, originY, layerPath]);
  const write = useMemo(() => {
    if (!run?.animated.length) return null;
    const { commands, animated } = run;
    /** @perFrame */
    const writeTileFrames = () => {
      const time = clock.time;
      if (run.lastTime === time) return;
      run.lastTime = time;
      let changed = false;
      for (let i = 0; i < animated.length; i++) {
        const group = animated[i]!;
        const frame = tileFrameAt(group.ends, group.offset, time);
        if (frame === group.frame) continue;
        group.frame = frame;
        for (let j = 0; j < group.cells.length; j++) {
          if (setFrame(commands, group.cells[j]!, frame)) changed = true;
        }
      }
      if (changed) drawRef.current?.setCommands(commands);
    };
    return writeTileFrames;
  }, [run, clock]);
  useRecordWriter(write);
  if (!canDraw || !run) return null;
  // Pixels it cannot read keep the user's shader over the texture itself: only the padding texels differ.
  const texture = atlasCell?.sheet ?? (isUnreadable ? drawn.texture : runtimeAtlas);
  // Only an outer CanvasTexture passes its sampler and maps to the padded copy, tile_set.cpp:5696-5727.
  const padsCell = source.usesTexturePadding && drawn.placeholderSheetSize && drawn.atlasCell;
  // Object3Ds keep the layer's canvas key.
  return (
    <object3D position={[itemOrigin.x, -itemOrigin.y, 0]}>
      <CanvasShaderSlot
        key={drawKey}
        shader={shader}
        textureOwner={drawn.textureOwner}
        jobSlot={drawn.jobSlot}
        commands={run.commands}
        drawRef={drawRef}
        texture={texture}
        canvasTexture={padsCell ? undefined : drawn.canvasTexture}
        sampler={padsCell ? sampler : drawn.sampler}
        finalModulate={finalModulate}
        firstOrder={renderOrder}
      />
    </object3D>
  );
}

const unpaddedSource = perObject((source: AtlasSourceModel) => ({ ...source, usesTexturePadding: false }));

function withoutPadding(cell: DrawableCell): DrawableCell {
  return { ...cell, source: unpaddedSource(cell.source) };
}

type TileRect = Extract<CanvasShaderCommand, { kind: 'rect' }>;

interface AnimatedCell {
  index: number;
  x: number;
  y: number;
  frames: ReturnType<typeof tileFrameRegions>;
  first: ReturnType<typeof placedRect>;
  second: ReturnType<typeof placedRect>;
  hidden: TileRect;
}

interface Playback {
  ends: Float32Array;
  offset: number;
  frame: number;
  cells: AnimatedCell[];
}

const endsOf = perObject(tileAnimationEnds);

function tileRun(
  cells: readonly DrawableCell[],
  tileSet: TileSetDraw,
  origin: Vector2,
  atlasCell: AtlasCell | undefined,
  layerPath: string
) {
  const commands = tileRectCommands(cells, tileSet, origin);
  const animated: Playback[] = [];
  const synchronised = new Map<Float32Array, Playback>();
  let layerId: bigint | undefined;
  let count = 0;
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i]!;
    const first = commands[i]!;
    const { animation } = cell.tile;
    if (!animation) {
      const region = atlasCell ? atlasRectRegion(first.region, atlasCell) : first.region;
      if (region) commands[count++] = atlasCell ? { ...first, region } : first;
      continue;
    }
    const ends = endsOf(animation);
    let group = synchronised.get(ends);
    if (!group) {
      group = { ends, offset: 0, frame: 0, cells: [] };
      if (animation.mode === TileAnimationMode.TILE_ANIMATION_MODE_DEFAULT) synchronised.set(ends, group);
      else {
        // The layer path stays stable across reloads. Godot's ObjectID depends on creation order.
        layerId ??= BigInt(variantHash(variant('STRING', layerPath)));
        const local = mapToLocalPx(tileSet, cell.coords);
        group.offset = tileAnimationOffset(local, layerId, ends[ends.length - 1]!);
      }
      animated.push(group);
    }
    const placed = animatedCell(count++, cell, first, atlasCell);
    group.cells.push(placed);
    setFrame(commands, placed, 0);
  }
  commands.length = count;
  // A captured variable boxes each fractional time. The run keeps a double field instead.
  return { commands, animated, lastTime: NaN };
}

// renderer_canvas_render.cpp:55-127
const boundsOf = perObject((frames: AnimatedCell['frames']) => {
  let bounds: Rect2 | null = null;
  const record = mutableCanvasRect();
  for (const frame of frames) {
    if (!frame) continue;
    const { rect } = textureRectRegionInto(record, frame.rect, frame.source, WHITE, frame);
    if (bounds) rect2MergeInto(bounds, bounds, rect);
    else bounds = { ...rect };
  }
  return bounds;
});

function animatedCell(index: number, cell: DrawableCell, command: TileRect, atlas?: AtlasCell): AnimatedCell {
  const { region } = command;
  const { x, y } = region.rect;
  const frames = tileFrameRegions(cell, region, atlas);
  const bounds = boundsOf(frames);
  const sliceBounds = bounds && { ...bounds, x: x + bounds.x, y: y + bounds.y };
  const placed = { ...command, sliceBounds };
  return {
    index,
    x,
    y,
    frames,
    first: placedRect(placed, atlas),
    second: placedRect(placed, atlas),
    hidden: { ...placed, region: { ...region, rect: { x, y, w: 0, h: 0 }, source: ZERO_RECT } },
  };
}

// Two commands per placement let every cell share the frame regions, even on a long sheet.
function placedRect(command: TileRect, atlas?: AtlasCell) {
  const { region } = command;
  return {
    ...command,
    region: { ...region, rect: { ...region.rect }, clipUv: atlas?.filterClip ?? region.clipUv },
  };
}

/** @perFrame */
function setFrame(commands: TileRect[], cell: AnimatedCell, frame: number): boolean {
  const current = commands[cell.index];
  const region = frame < 0 ? null : cell.frames[frame];
  if (!region) {
    if (current === cell.hidden) return false;
    commands[cell.index] = cell.hidden;
    return true;
  }
  const next = current === cell.first ? cell.second : cell.first;
  const rect = region.rect;
  rect2SetInto(next.region.rect, cell.x + rect.x, cell.y + rect.y, rect.w, rect.h);
  next.region.source = region.source;
  commands[cell.index] = next;
  return true;
}
