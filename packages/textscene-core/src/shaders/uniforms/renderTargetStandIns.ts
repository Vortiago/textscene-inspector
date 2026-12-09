import type { Texture } from 'three';

/** Written by `standsForRenderTarget`: textures a reader binds where Godot binds its render target. */
const standIns = new WeakSet<Texture>();

/** Marks `texture` as Godot's render target, which holds one level (`renderer_canvas_render_rd.cpp:432`). */
export function standsForRenderTarget(texture: Texture): void {
  standIns.add(texture);
}

/** @perFrame */
export function isRenderTargetStandIn(texture: Texture): boolean {
  return standIns.has(texture);
}
