/** Node2D: the base of Godot's 2D (CanvasItem) world hierarchy. */

import type { Rgba } from '../../../godot/math/math';
import type { Vector2 } from '../../../godot/math/vector';

/** The decomposed 2D local transform (pixels, radians; Godot +Y-down space). */
export interface Node2DLocalTransform {
  position: Vector2;
  rotation: number;
  scale: Vector2;
  /** Radians; shear tilting the local Y axis relative to X (Godot T·R·Skew·S). */
  skew?: number;
}

export interface Node2DProperties {
  name: string;
  parent?: string;
  instance?: string;
  index?: number;
  visible?: boolean;

  /** Local 2D transform (from `position`/`rotation`/`scale`, or decomposed from `transform`). */
  position: Vector2;
  /** Radians. */
  rotation: number;
  scale: Vector2;
  /** Radians; applied as a shear, as in Godot. */
  skew: number;

  /** Draw-order index (CanvasItem.z_index). */
  z_index: number;
  /** When true, z_index is relative to the parent (default true). */
  z_as_relative: boolean;
  /** When true, the node draws behind its parent (CanvasItem, default false). */
  show_behind_parent: boolean;
  /**
   * CanvasItem `top_level`: the item parents at the canvas rather than at the
   * node above it, so nothing from above the break composes onto it
   * (`canvas_item.cpp:565-571` returns nullptr before the parent cast runs).
   */
  top_level: boolean;

  /**
   * CanvasItem `clip_children` (`CanvasItem::ClipChildrenMode`, `canvas_item.h:71-74`): the node's
   * own drawing masks the children that draw at its `z_final`. Default `DISABLED`.
   */
  clip_children: number;

  /** CanvasItem RGBA tint; multiplies onto this node and all descendants. */
  modulate: Rgba;
  /** CanvasItem RGBA tint; multiplies onto this node's own pixels only (not inherited). */
  self_modulate: Rgba;
  /**
   * CanvasItem `light_mask`: which 2D lights may reach this item. A light
   * applies iff `light_mask & light.range_item_cull_mask != 0`, so the Godot
   * default of `1` is what makes an ordinary item take an ordinary light.
   * Per-item and not inherited by children.
   */
  light_mask: number;
  visibility_layer: number;
  /**
   * CanvasItem `texture_filter` (`scene/main/canvas_item.h:52-60`). `0` is PARENT_NODE, the
   * default (`canvas_item.h:123`): the nearest ancestor's concrete value, else the viewport's.
   */
  texture_filter: number;
  /** CanvasItem `texture_repeat` (`canvas_item.h:63-69`). `0` is PARENT_NODE, the default (`canvas_item.h:124`). */
  texture_repeat: number;

  /** When true, CanvasItem descendants are sorted by their world-space Y position. */
  y_sort_enabled: boolean;
  /** Y offset applied to sort keys (only meaningful for TileMapLayer tiles). */
  y_sort_origin: number;

  /**
   * CanvasItem `material`: an `ExtResource`/`SubResource` reference to a
   * `CanvasItemMaterial` (or a ShaderMaterial, which is not implemented).
   */
  materialPath?: string;
  /**
   * When true the node draws with its parent's material instead of its own,
   * inherited up the chain until a node supplies one (CanvasItem, default false).
   */
  use_parent_material: boolean;
  /** `instance_shader_parameters/<name>`: the text of the node's value of each `instance` uniform. */
  instanceShaderParameters: Readonly<Record<string, string>>;
}
