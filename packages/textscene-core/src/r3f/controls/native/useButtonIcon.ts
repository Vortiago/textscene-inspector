import { useMemo } from 'react';
import type * as THREE from 'three';
import { useNodeReference } from '../../../resources/reading';
import type { ButtonProperties } from '../../../nodes/2d/ui/button/types';
import type { Rect2 } from '../../../godot/math/rect2';
import { useNodeIcon } from './useIconTexture';
import { useItemLinearColor } from '../../canvasItemModulate';
import type { Rgba } from '../../../godot/math/math';
import { tintColor } from './buttonBase';
import type { SolveNode } from './solveTree';

/** Button draws its icon at the solved rect, whether the property or the theme supplied it. */
export function useButtonIcon(
  solveNode: SolveNode,
  ref: string | undefined,
  givenIcon: ButtonProperties['themeIcon'],
  rect: Rect2 | undefined
) {
  // button.cpp:224-227,408
  const name = givenIcon?.name ?? (ref ? undefined : 'icon');
  const own = useNodeReference(ref, solveNode.resources);
  const selected = name === undefined ? own : solveNode.icons[name];
  const texture = useNodeIcon(rect && selected, rect ? (givenIcon?.vendoredUrl ?? null) : null, 'draw_rect');
  return rect && texture ? { rect, texture } : null;
}

/** An icon's `base` modulate times the item's own tint, converted to linear once (`button.cpp:278-330`). */
export function useIconModulate(base: Rgba, tint: Rgba): { color: THREE.Color; opacity: number } {
  const srgb = useMemo(() => tintColor(base, tint), [base, tint]);
  const color = useItemLinearColor(srgb);
  return { color, opacity: srgb.a };
}
