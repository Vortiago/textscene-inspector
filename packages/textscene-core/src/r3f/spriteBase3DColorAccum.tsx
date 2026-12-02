/**
 * `SpriteBase3D::_get_color_accum()` (`sprite_3d.cpp:36-52`): a sprite's drawn
 * colour is its parent's accumulated colour × its own modulate, all four channels,
 * used as the vertex colour at `:124`. `parent_sprite` is the immediate parent only
 * (`sprite_3d.cpp:75`), so this is not the cascading modulate of the canvas item chain.
 */

import { createContext, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { TscnNode } from '../parser/types.js';
import { descendsFromClass } from '../godot/classdb/classBaseTypes.js';
import { multiplyModulate, WHITE_MODULATE } from './canvasItemModulate.js';
import type { Rgba } from '../godot/math/math.js';

/** The immediate parent's accumulation, white unless that parent is a SpriteBase3D. */
const ParentColorAccumContext = createContext<Rgba>(WHITE_MODULATE);

/** One node's step of the accumulation: the four `*=` at `sprite_3d.cpp:47-50`. */
function accumulate(parentAccum: Rgba, modulate: Rgba): Rgba {
  return multiplyModulate(parentAccum, modulate);
}

/** This sprite's own `_get_color_accum()`, in the sRGB space Godot multiplies in. */
export function useSpriteBase3DColorAccum(modulate: Rgba): Rgba {
  const parentAccum = useContext(ParentColorAccumContext);
  return useMemo(() => accumulate(parentAccum, modulate), [parentAccum, modulate]);
}

/**
 * Publishes `node`'s accumulation to its children, or white outside the family.
 * It takes a node, never a value, and the dispatcher wraps every node's children
 * in it, so an intervening non-sprite restarts the accumulation at white.
 */
export function SpriteBase3DChildAccum({ node, children }: { node: TscnNode; children: ReactNode }) {
  const parentAccum = useContext(ParentColorAccumContext);
  const modulate = (node.properties as { modulate?: Rgba }).modulate;
  const value = useMemo(
    () =>
      modulate && descendsFromClass(node.type, 'SpriteBase3D')
        ? accumulate(parentAccum, modulate)
        : WHITE_MODULATE,
    [node.type, modulate, parentAccum]
  );
  return <ParentColorAccumContext.Provider value={value}>{children}</ParentColorAccumContext.Provider>;
}
