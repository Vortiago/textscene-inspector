import { describe, it, expect } from 'vitest';
import { transform2DDecompose } from '../../../godot/math/transform2d.js';
import { parseNode2D, parseNodeTransform2D } from './parser';
import { heading } from '../../../parser/testing/parserKit';

describe('parseNode2D', () => {
  it('parses discrete position / rotation / scale', () => {
    const p = parseNode2D(heading('Node2D', { name: 'N' }), {
      position: 'Vector2(100, 50)',
      rotation: '1.5707963',
      scale: 'Vector2(2, 3)',
    });
    expect(p.position).toEqual({ x: 100, y: 50 });
    expect(p.rotation).toBeCloseTo(1.5707963);
    expect(p.scale).toEqual({ x: 2, y: 3 });
  });

  it('reads a boolean in a numeric slot as 1 or 0, as Godot stores it', () => {
    const p = parseNode2D(heading('Node2D', { name: 'N' }), { z_index: 'true', rotation: 'true' });
    expect(p.z_index).toBe(1);
    expect(p.rotation).toBe(1);
  });

  it('converts rotation_degrees to radians', () => {
    expect(parseNode2D(heading('Node2D', { name: 'N' }), { rotation_degrees: '90' }).rotation).toBeCloseTo(
      Math.PI / 2
    );
  });

  it('reads rotation_degrees as Godot rounds it, p_y * (PI / 180)', () => {
    // 0.05235987755982988 is what (3 * PI) / 180 gives; Godot's expression gives ...89.
    expect(parseNode2D(heading('Node2D', { name: 'N' }), { rotation_degrees: '3' }).rotation).toBe(
      0.05235987755982989
    );
  });

  it('applies Godot defaults (pos 0, rot 0, scale 1, z_as_relative true)', () => {
    const p = parseNode2D(heading('Node2D', { name: 'N' }), {});
    expect(p.position).toEqual({ x: 0, y: 0 });
    expect(p.rotation).toBe(0);
    expect(p.scale).toEqual({ x: 1, y: 1 });
    expect(p.z_index).toBe(0);
    expect(p.z_as_relative).toBe(true);
    // CanvasItem.light_mask is 1, which is what makes a default item take a
    // default light.
    expect(p.light_mask).toBe(1);
  });

  it("reads each instance_shader_parameters/ value's text by uniform name", () => {
    const parsed = parseNode2D(heading('Sprite2D', { name: 'N' }), {
      'instance_shader_parameters/tint': 'Color(1, 0, 0, 1)',
      'instance_shader_parameters/strength': '0.5',
    });

    expect(parsed.instanceShaderParameters).toEqual({ tint: 'Color(1, 0, 0, 1)', strength: '0.5' });
  });

  it('parses top_level, which detaches the item from its parent item', () => {
    // `CanvasItem::get_parent_item()` short-circuits to nullptr on this flag
    // (canvas_item.cpp:565-571), so the renderer needs it, not just the linter.
    expect(parseNode2D(heading('Node2D', { name: 'N' }), { top_level: 'true' }).top_level).toBe(true);
    expect(parseNode2D(heading('Node2D', { name: 'N' }), {}).top_level).toBe(false);
  });

  it('parses texture_filter and texture_repeat, which default to PARENT_NODE', () => {
    // `CanvasItem::texture_filter` and `texture_repeat` start at PARENT_NODE (`canvas_item.h:123-124`),
    // 0 in both enums, so an unset node defers to its ancestors.
    const unset = parseNode2D(heading('Node2D', { name: 'N' }), {});
    expect(unset.texture_filter).toBe(0);
    expect(unset.texture_repeat).toBe(0);
    const set = parseNode2D(heading('Node2D', { name: 'N' }), { texture_filter: '1', texture_repeat: '2' });
    expect(set.texture_filter).toBe(1);
    expect(set.texture_repeat).toBe(2);
  });

  it('keeps the default z_index for a value set_z_index refuses (canvas_item.cpp:668-669)', () => {
    const zIndexOf = (z_index: string) => parseNode2D(heading('Node2D', { name: 'N' }), { z_index }).z_index;
    expect(['-4097', '-4096', '4096', '4097'].map(zIndexOf)).toEqual([0, -4096, 4096, 0]);
  });

  it('parses clip_children, which defaults to DISABLED and keeps the default past CLIP_CHILDREN_MAX', () => {
    // `set_clip_children_mode` fails on a value at or past `CLIP_CHILDREN_MAX` (`canvas_item.cpp:1733`).
    const clip = (value?: string) =>
      parseNode2D(heading('Node2D', { name: 'N' }), value === undefined ? {} : { clip_children: value })
        .clip_children;
    expect([clip(), clip('1'), clip('2'), clip('3')]).toEqual([0, 1, 2, 0]);
  });

  it('parses light_mask, the CanvasItem side of Godot 2D light culling', () => {
    // 512 shares no bit with a light's default range_item_cull_mask of 1.
    expect(parseNode2D(heading('Node2D', { name: 'N' }), { light_mask: '512' }).light_mask).toBe(512);
    // 0 is legal and means "no light reaches me".
    expect(parseNode2D(heading('Node2D', { name: 'N' }), { light_mask: '0' }).light_mask).toBe(0);
  });

  it('warns and falls back to 1 on an invalid light_mask', () => {
    expect(parseNode2D(heading('Node2D', { name: 'N' }), { light_mask: 'nonsense' }).light_mask).toBe(1);
  });

  it('transform= wins over discrete props and is decomposed', () => {
    // x_axis=(2,0), y_axis=(0,3), origin=(10,20): no rotation, scale (2,3).
    const p = parseNode2D(heading('Node2D', { name: 'N' }), {
      transform: 'Transform2D(2, 0, 0, 3, 10, 20)',
      position: 'Vector2(99, 99)',
    });
    expect(p.position).toEqual({ x: 10, y: 20 });
    expect(p.rotation).toBeCloseTo(0);
    expect(p.scale.x).toBeCloseTo(2);
    expect(p.scale.y).toBeCloseTo(3);
  });

  it('reads the discrete skew property (radians, default 0)', () => {
    expect(parseNode2D(heading('Node2D', { name: 'N' }), {}).skew).toBe(0);
    expect(parseNode2D(heading('Node2D', { name: 'N' }), { skew: '0.5' }).skew).toBeCloseTo(0.5);
  });

  it('takes skew from the transform= matrix when present (not the discrete prop)', () => {
    // Sheared matrix carries skew=π/6; the discrete skew prop is ignored when
    // the matrix form wins (consistent with rotation/scale).
    const p = parseNode2D(heading('Node2D', { name: 'N' }), {
      transform: 'Transform2D(1, 0, -0.5, 0.8660254, 0, 0)',
      skew: '99',
    });
    expect(p.skew).toBeCloseTo(Math.PI / 6, 5);
  });

  it('reads z_index and the instance attribute', () => {
    const p = parseNode2D(heading('Node2D', { name: 'N', instance: 'ExtResource("1_s")' }), {
      z_index: '5',
    });
    expect(p.z_index).toBe(5);
    expect(p.instance).toBe('ExtResource("1_s")');
  });

  it('parses the CanvasItem modulate tint (defaults white opaque)', () => {
    expect(parseNode2D(heading('Node2D', { name: 'N' }), {}).modulate).toEqual({
      r: 1,
      g: 1,
      b: 1,
      a: 1,
    });
    const cyan = parseNode2D(heading('Node2D', { name: 'N' }), {
      modulate: 'Color(0, 1, 1, 1)',
    }).modulate;
    expect(cyan.r).toBeCloseTo(0);
    expect(cyan.g).toBeCloseTo(1);
    expect(cyan.b).toBeCloseTo(1);
  });
});

describe('parseNodeTransform2D, decomposed', () => {
  const decomposeTransform2D = (text: string) => {
    const columns = parseNodeTransform2D(text);
    return columns && transform2DDecompose(columns);
  };

  it('extracts a 90° rotation from the x-axis', () => {
    // rotation +90°: x_axis=(0,1), y_axis=(-1,0).
    const d = decomposeTransform2D('Transform2D(0, 1, -1, 0, 0, 0)')!;
    expect(d.rotation).toBeCloseTo(Math.PI / 2);
    expect(d.scale.x).toBeCloseTo(1);
    expect(d.scale.y).toBeCloseTo(1);
  });

  it('folds a negative determinant (flip) into scale.y sign', () => {
    // x_axis=(1,0), y_axis=(0,-1): det = -1 ⇒ scale.y negative.
    const d = decomposeTransform2D('Transform2D(1, 0, 0, -1, 0, 0)')!;
    expect(d.scale.y).toBeCloseTo(-1);
  });

  it('gives parallel axes a zero y scale, as Godot get_scale does with SIGN(0)', () => {
    const d = decomposeTransform2D('Transform2D(1, 0, 2, 0, 0, 0)')!;
    expect(d.scale.y).toBe(0);
    expect(d.skew).toBe(0);
  });

  it('returns null on malformed input', () => {
    expect(decomposeTransform2D('not a transform')).toBeNull();
  });

  it('extracts skew from a sheared matrix (Godot get_skew)', () => {
    // rot=0, skew=π/6, scale=(1,1): x_axis=(1,0), y_axis=(-sin30°, cos30°).
    const d = decomposeTransform2D('Transform2D(1, 0, -0.5, 0.8660254, 0, 0)')!;
    expect(d.rotation).toBeCloseTo(0, 5);
    expect(d.scale.x).toBeCloseTo(1, 5);
    expect(d.scale.y).toBeCloseTo(1, 5);
    expect(d.skew).toBeCloseTo(Math.PI / 6, 5);
  });

  it('reports zero skew for an orthonormal (rotation-only) matrix', () => {
    expect(decomposeTransform2D('Transform2D(0, 1, -1, 0, 0, 0)')!.skew).toBeCloseTo(0, 6);
  });
});

describe('an int scalar the engine narrows', () => {
  it('reads z_index as the int32 Godot stores, so the linter agrees', () => {
    // Unnarrowed, the previewer would put the node at z = 4.29e8, behind the
    // camera, while the linter reads -1 and finds it in range.
    const p = parseNode2D(heading('Node2D', { name: 'N' }), { z_index: '4294967295' });

    expect(p.z_index).toBe(-1);
  });

  it('keeps an unsigned mask unsigned, because its setter takes uint32_t', () => {
    // `CanvasItem::set_light_mask(int)` is signed (canvas_item.h:98), so the
    // same spelling reads differently here on purpose.
    const p = parseNode2D(heading('Node2D', { name: 'N' }), { light_mask: '4294967295' });

    expect(p.light_mask).toBe(-1);
  });
});
