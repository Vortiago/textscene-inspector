---
type: Isometric Dungeon
category: Complex Scenes
fixture: dungeon.tscn
image: complex-isometric-dungeon
renders_as: Godot's isometric dungeon demo — one whole scene
---

# Isometric Dungeon

Godot's isometric dungeon demo: a large map of stone walls, pillars and floor tiles, with
jars, coins, doors, enemies, candles and lights.

## What it exercises

- A large isometric TileMapLayer
- Sprite2D props as PackedScene instances inside a `y_sort_enabled` subtree
- Draw order and occlusion down the isometric depth
- 61 Polygon2D nodes: soft shadows, floor decals and additive torch pools
- A CanvasModulate over 45 PointLight2D nodes and 8 LightOccluder2D nodes

Draw order and the light pass match.

With `?canvasItem=translated`, the canvas template draws the scene in Godot's batches
(`renderer_canvas_render_rd.cpp:2190`), and it matches as the classic draw does.

## Known limitations

- **Needs runtime** The candle sparks draw here and not in Godot's first frame (see Candle).

## The pieces on their own

Each section below shows one of the dungeon's own PackedScenes on a neutral backdrop, so a
difference has one owner. The wrappers in `scenes/isometric/previews/` only re-centre them.

## Candle
<!-- compare: image=complex-isometric-dungeon-candle status=limitation fixture=previews/candle_preview.tscn -->

A wick, four CPUParticles2D emitters and two PointLight2D nodes. The wick, the flame and the
light pools match.

- **Needs runtime** The previewer draws each emitter settled over one lifetime, so a spark
  above the flame shows here and not in Godot's first frame. At the same instant
  (`pnpm ref:diff --particles settle`), the candle and the whole dungeon match Godot.

## Internal shadow
<!-- compare: image=complex-isometric-dungeon-internal-shadow status=done fixture=previews/internal_shadow_preview.tscn -->

One Polygon2D with a gradient texture and UVs outside 0 to 1. It matches Godot.

## Goblin
<!-- compare: image=complex-isometric-dungeon-goblin status=done fixture=previews/goblin_preview.tscn -->

A CharacterBody2D with an AnimatedSprite2D, a drop-shadow Sprite2D, a Camera2D and a hidden
LightOccluder2D. The sprite, its frame and the drop shadow match Godot.
