import { variant, type SceneValue, type Variant } from '@textscene/renderer';

export interface Vector2 {
  readonly x: number;
  readonly y: number;
}

/** `get` answers a Vector2 as the `.tscn` text spells it, such as `Vector2(110, 45)`. */
export function parseVector2(value: SceneValue | null): Vector2 {
  const match =
    typeof value === 'object' && value?.type === 'Vector2' && /\(([^,]+),([^)]+)\)/.exec(value.text);
  if (!match) throw new Error(`expected a Vector2, got ${JSON.stringify(value)}`);
  return { x: Number(match[1]), y: Number(match[2]) };
}

export function vector2({ x, y }: Vector2): Variant {
  return variant(`Vector2(${x}, ${y})`);
}

export function distance(a: Vector2, b: Vector2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
