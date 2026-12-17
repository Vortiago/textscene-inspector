import type { TileGrid } from './types';
import { posmod } from '../../godot/math/math';
import { storedReal as f } from '../../godot/math/real';
import { vector2Add, vector2Cross, type Vector2 } from '../../godot/math/vector';
import { TileLayout, TileOffsetAxis, TileShape } from '../../godot/scene/tileSet';

/** Shapes whose cells stagger along an offset axis; everything else is plain square. */
function isStaggered(shape: number): boolean {
  return (
    shape === TileShape.TILE_SHAPE_ISOMETRIC ||
    shape === TileShape.TILE_SHAPE_HALF_OFFSET_SQUARE ||
    shape === TileShape.TILE_SHAPE_HEXAGON
  );
}

/** Godot's offset-axis overlap ratio: hexagons overlap by ¼, isometric by ½. */
function overlapRatio(shape: number): number {
  if (shape === TileShape.TILE_SHAPE_ISOMETRIC) return 0.5;
  if (shape === TileShape.TILE_SHAPE_HEXAGON) return 0.75;
  return 1; // half-offset square: staggered, no overlap
}

export function mapToLocalPx(grid: TileGrid, cell: Vector2): Vector2 {
  let x = cell.x;
  let y = cell.y;

  if (isStaggered(grid.shape)) {
    const ratio = overlapRatio(grid.shape);
    if (grid.offsetAxis === TileOffsetAxis.TILE_OFFSET_AXIS_HORIZONTAL) {
      switch (grid.layout) {
        case TileLayout.TILE_LAYOUT_STACKED:
          x += posmod(y, 2) === 0 ? 0 : 0.5;
          break;
        case TileLayout.TILE_LAYOUT_STACKED_OFFSET:
          x += posmod(y, 2) === 1 ? 0 : 0.5;
          break;
        case TileLayout.TILE_LAYOUT_STAIRS_RIGHT:
          x += y / 2;
          break;
        case TileLayout.TILE_LAYOUT_STAIRS_DOWN: {
          const rawX = x;
          x = rawX / 2;
          y = y * 2 + rawX;
          break;
        }
        case TileLayout.TILE_LAYOUT_DIAMOND_RIGHT: {
          const rawX = x;
          x = (rawX + y) / 2;
          y = y - rawX;
          break;
        }
        case TileLayout.TILE_LAYOUT_DIAMOND_DOWN: {
          const rawX = x;
          x = (rawX - y) / 2;
          y = y + rawX;
          break;
        }
      }
      y *= ratio; // overlap on the offset axis (horizontal axis ⇒ y)
    } else {
      switch (grid.layout) {
        case TileLayout.TILE_LAYOUT_STACKED:
          y += posmod(x, 2) === 0 ? 0 : 0.5;
          break;
        case TileLayout.TILE_LAYOUT_STACKED_OFFSET:
          y += posmod(x, 2) === 1 ? 0 : 0.5;
          break;
        case TileLayout.TILE_LAYOUT_STAIRS_RIGHT: {
          const rawY = y;
          y = rawY / 2;
          x = x * 2 + rawY;
          break;
        }
        case TileLayout.TILE_LAYOUT_STAIRS_DOWN:
          y += x / 2;
          break;
        case TileLayout.TILE_LAYOUT_DIAMOND_RIGHT: {
          const rawY = y;
          y = (rawY - x) / 2;
          x = x + rawY;
          break;
        }
        case TileLayout.TILE_LAYOUT_DIAMOND_DOWN: {
          const rawY = y;
          y = (rawY + x) / 2;
          x = x - rawY;
          break;
        }
      }
      x *= ratio; // overlap on the offset axis (vertical axis ⇒ x)
    }
  }

  return { x: (x + 0.5) * grid.tileSize.x, y: (y + 0.5) * grid.tileSize.y };
}

const SQUARE_BIAS = 0.00005;

/** A layout's remap of the smart-floored position, and the cell shifts for the two corner triangles. */
interface LayoutRule {
  cell: Vector2;
  firstTriangle: Vector2;
  secondTriangle: Vector2;
}

type LayoutRuleOf = (position: Vector2) => LayoutRule;

const at = (x: number, y: number): Vector2 => ({ x, y });
const floorOf = (x: number, y: number): Vector2 => at(Math.floor(x), Math.floor(y));
const isOdd = (value: number): boolean => posmod(value, 2) !== 0;

/** tile_set.cpp:1653-1702, indexed by `TileLayout`: the triangles are top-left, then top-right. */
const HORIZONTAL_RULES: readonly LayoutRuleOf[] = [
  ({ x, y }) => {
    const odd = isOdd(Math.floor(y));
    return { cell: floorOf(x, y), firstTriangle: at(odd ? 0 : -1, -1), secondTriangle: at(odd ? 1 : 0, -1) };
  },
  ({ x, y }) => {
    const odd = isOdd(Math.floor(y));
    return { cell: floorOf(x, y), firstTriangle: at(odd ? -1 : 0, -1), secondTriangle: at(odd ? 0 : 1, -1) };
  },
  ({ x, y }) => ({ cell: floorOf(f(x - f(y / 2)), y), firstTriangle: at(0, -1), secondTriangle: at(1, -1) }),
  ({ x, y }) => ({
    cell: floorOf(f(x * 2), f(f(y / 2) - x)),
    firstTriangle: at(-1, 0),
    secondTriangle: at(1, -1),
  }),
  ({ x, y }) => ({
    cell: floorOf(f(x - f(y / 2)), f(f(y / 2) + x)),
    firstTriangle: at(0, -1),
    secondTriangle: at(1, 0),
  }),
  ({ x, y }) => ({
    cell: floorOf(f(x + f(y / 2)), f(f(y / 2) - x)),
    firstTriangle: at(-1, 0),
    secondTriangle: at(0, -1),
  }),
];

/** tile_set.cpp:1717-1779, indexed by `TileLayout`: the triangles are top-left, then bottom-left. */
const VERTICAL_RULES: readonly LayoutRuleOf[] = [
  ({ x, y }) => {
    const odd = isOdd(Math.floor(x));
    return { cell: floorOf(x, y), firstTriangle: at(-1, odd ? 0 : -1), secondTriangle: at(-1, odd ? 1 : 0) };
  },
  ({ x, y }) => {
    const odd = isOdd(Math.floor(x));
    return { cell: floorOf(x, y), firstTriangle: at(-1, odd ? -1 : 0), secondTriangle: at(-1, odd ? 0 : 1) };
  },
  ({ x, y }) => ({
    cell: floorOf(f(f(x / 2) - y), f(y * 2)),
    firstTriangle: at(0, -1),
    secondTriangle: at(-1, 1),
  }),
  ({ x, y }) => ({ cell: floorOf(x, f(y - f(x / 2))), firstTriangle: at(-1, 0), secondTriangle: at(-1, 1) }),
  ({ x, y }) => ({
    cell: floorOf(f(f(x / 2) - y), f(y + f(x / 2))),
    firstTriangle: at(0, -1),
    secondTriangle: at(-1, 0),
  }),
  ({ x, y }) => ({
    cell: floorOf(f(f(x / 2) + y), f(y - f(x / 2))),
    firstTriangle: at(-1, 0),
    secondTriangle: at(0, 1),
  }),
];

/** tile_set.cpp:1642-1646: the row Godot's smart floor starts a half cell in. */
function smartFloorHorizontal(position: Vector2, grid: TileGrid): Vector2 {
  const isStaggeredRow =
    isOdd(Math.floor(position.y)) !== (grid.layout === TileLayout.TILE_LAYOUT_STACKED_OFFSET);
  if (!isStaggeredRow) return floorOf(position.x, position.y);
  return at(f(Math.floor(f(position.x + 0.5)) - 0.5), Math.floor(position.y));
}

/** tile_set.cpp:1706-1710: the column Godot's smart floor starts a half cell in. */
function smartFloorVertical(position: Vector2, grid: TileGrid): Vector2 {
  const isStaggeredColumn =
    isOdd(Math.floor(position.x)) !== (grid.layout === TileLayout.TILE_LAYOUT_STACKED_OFFSET);
  if (!isStaggeredColumn) return floorOf(position.x, position.y);
  return at(Math.floor(position.x), f(Math.floor(f(position.y + 0.5)) - 0.5));
}

/** An unknown layout keeps the smart floor, which `Vector2i(ret)` truncates (tile_set.cpp:1779). */
function truncatedCell(floored: Vector2): Vector2 {
  return at(Math.trunc(floored.x), Math.trunc(floored.y));
}

function staggeredHorizontalCell(position: Vector2, grid: TileGrid, ratio: number): Vector2 {
  const floored = smartFloorHorizontal(position, grid);
  const inTile = at(f(position.x - floored.x), f(position.y - floored.y));
  const fromTop = at(f(inTile.x - 0.5), inTile.y);
  const slope = f(f(1 / ratio) - 1);
  const ruleOf = HORIZONTAL_RULES[grid.layout];
  if (!ruleOf) return truncatedCell(floored);
  const rule = ruleOf(floored);
  if (vector2Cross(fromTop, at(-0.5, slope)) <= 0) return vector2Add(rule.cell, rule.firstTriangle);
  if (vector2Cross(fromTop, at(0.5, slope)) > 0) return vector2Add(rule.cell, rule.secondTriangle);
  return rule.cell;
}

function staggeredVerticalCell(position: Vector2, grid: TileGrid, ratio: number): Vector2 {
  const floored = smartFloorVertical(position, grid);
  const inTile = at(f(position.x - floored.x), f(position.y - floored.y));
  const fromLeft = at(inTile.x, f(inTile.y - 0.5));
  const slope = f(f(1 / ratio) - 1);
  const ruleOf = VERTICAL_RULES[grid.layout];
  if (!ruleOf) return truncatedCell(floored);
  const rule = ruleOf(floored);
  if (vector2Cross(fromLeft, at(slope, -0.5)) > 0) return vector2Add(rule.cell, rule.firstTriangle);
  if (vector2Cross(fromLeft, at(slope, 0.5)) <= 0) return vector2Add(rule.cell, rule.secondTriangle);
  return rule.cell;
}

/** `TileSet::local_to_map` (tile_set.cpp:1613-1779): the grid cell a local pixel position falls in. */
export function localToMapCell(grid: TileGrid, local: Vector2): Vector2 {
  const scaled = at(f(local.x / grid.tileSize.x), f(local.y / grid.tileSize.y));
  if (!isStaggered(grid.shape)) {
    return floorOf(f(scaled.x + SQUARE_BIAS), f(scaled.y + SQUARE_BIAS));
  }
  const ratio = overlapRatio(grid.shape);
  if (grid.offsetAxis === TileOffsetAxis.TILE_OFFSET_AXIS_HORIZONTAL) {
    return staggeredHorizontalCell(at(scaled.x, f(scaled.y / ratio)), grid, ratio);
  }
  return staggeredVerticalCell(at(f(scaled.x / ratio), scaled.y), grid, ratio);
}
