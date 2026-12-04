/** Where a material stands in Godot's append order of an instance's materials. */
export interface MaterialOrder {
  /** Godot's index of the surface that draws it, or `OVERLAY_SURFACE`. */
  readonly surface: number;
  /** 0 for the surface's own material, then each `next_pass` (`material_storage.cpp:2439`). */
  readonly pass: number;
}

/** `material_overlay` appends after every surface (`renderer_scene_cull.cpp:4182`). */
export const OVERLAY_SURFACE = Number.MAX_SAFE_INTEGER;

export const FIRST_MATERIAL: MaterialOrder = { surface: 0, pass: 0 };
