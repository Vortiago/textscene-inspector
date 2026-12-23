import { useMemo } from 'react';
import type { Rgba } from '../../godot/math/math';
import type { Vector2 } from '../../godot/math/vector';
import type { ShaderText } from '../../resources/materials/shadermaterial/types';
import { cellsInAtlasGrid, type DrawableCell } from '../../resources/tileset/drawableCell';
import type { AtlasSourceModel } from '../../resources/tileset/types';
import { useCanvasItemTextureSampledBy } from '../canvasItemTexture';
import type { CanvasItemTextureSampler } from '../canvasItemTextureSampler';
import type { AtlasCell } from '../../resources/useTexture2D';
import { atlasRectRegion, type CanvasShaderCommand } from './canvasCommands';
import { CanvasShaderSlot } from './CanvasShaderSlot';
import { useRuntimeAtlasTexture } from './paddedAtlasTexture';
import { tileRectCommands, type TileSetDraw } from './tileCommands';

interface TileShaderRunProps {
  shader: ShaderText;
  source: AtlasSourceModel;
  cells: readonly DrawableCell[];
  tileSet: TileSetDraw;
  /** `Item::final_modulate` of the tile item, in sRGB. */
  finalModulate: Rgba;
  sampler: CanvasItemTextureSampler;
  renderOrder: number;
  /** `canvas_items_position` of the run's quadrant, where its canvas item sits in the layer. */
  itemOrigin: Vector2;
}

/** A tile item's run of one atlas source drawn as rects through a user's canvas_item shader. */
export function TileShaderRun({
  shader,
  source,
  cells,
  tileSet,
  finalModulate,
  sampler,
  renderOrder,
  itemOrigin,
}: TileShaderRunProps) {
  // The image of a CanvasTexture around an AtlasTexture is the cell, and its RID is the whole sheet.
  const drawn = useCanvasItemTextureSampledBy(sampler, source.texture, {
    // `tile_set.cpp:5625,5702`
    readsImage: source.usesTexturePadding,
  });
  const { texture: runtimeAtlas, drawKey } = useRuntimeAtlasTexture(drawn, source);
  const isUnreadable = runtimeAtlas === 'unreadable';
  // An unpadded AtlasTexture draws its region from its whole atlas (`atlas_texture.cpp:180-191`).
  const atlasCell = source.usesTexturePadding ? undefined : drawn.atlasCell;
  const { x: originX, y: originY } = itemOrigin;
  const commands = useMemo(() => {
    // tile_set.cpp:4729-4745
    if (!drawn.size) return null;
    const placed = cellsInAtlasGrid(cells, source, drawn.size);
    const sampled = isUnreadable ? placed.map(withoutPadding) : placed;
    const rects = tileRectCommands(sampled, tileSet, { x: originX, y: originY });
    return atlasCell ? rectsOnAtlas(rects, atlasCell) : rects;
  }, [cells, source, drawn.size, isUnreadable, atlasCell, tileSet, originX, originY]);
  // A source with no texture, a pending one or a failed one draws nothing (`tile_map_layer.cpp:2676-2677`).
  if (!source.texture || drawn.missing || !drawn.texture) return null;
  // Nothing while the first padded copy builds: the pending load holds the frame a capture waits for.
  if (runtimeAtlas === 'building') return null;
  // No size to place the cells by, so no cell draws.
  if (!commands) return null;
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
        commands={commands}
        texture={texture}
        canvasTexture={padsCell ? undefined : drawn.canvasTexture}
        sampler={padsCell ? sampler : drawn.sampler}
        finalModulate={finalModulate}
        firstOrder={renderOrder}
      />
    </object3D>
  );
}

function withoutPadding(cell: DrawableCell): DrawableCell {
  return { ...cell, source: { ...cell.source, usesTexturePadding: false } };
}

function rectsOnAtlas(rects: readonly CanvasShaderCommand[], atlasCell: AtlasCell): CanvasShaderCommand[] {
  return rects.flatMap((command): CanvasShaderCommand[] => {
    if (command.kind !== 'rect') return [command];
    const region = atlasRectRegion(command.region, atlasCell);
    return region ? [{ ...command, region }] : [];
  });
}
