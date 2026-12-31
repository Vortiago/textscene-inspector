import { describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { DebugDraw } from '../../../godot/scene/viewport';
import { heading } from '../../../parser/testing/parserKit';
import { parseSubViewport } from './parser';

/**
 * Defaults are Godot's own (doc/classes/SubViewport.xml and Viewport.xml): a wrong
 * default changes what an unset property renders as, which no fixture catches.
 */
describe('parseSubViewport', () => {
  it('parses name and parent, and carries no transform (happy path)', () => {
    const result = parseSubViewport(heading('SubViewport', { name: 'RenderBooth', parent: '.' }), {
      size: 'Vector2i(600, 400)',
    });
    expect(result.name).toBe('RenderBooth');
    expect(result.parent).toBe('.');
    // A SubViewport derives from Viewport and Node, so it has no spatial
    // transform, and `SubViewportProperties` omits the field.
    expect('transform' in result).toBe(false);
  });

  it('keeps all 32 canvas layer bits, including a mask that shows nothing', () => {
    const view = heading('SubViewport', { name: 'Screen' });
    expect(parseSubViewport(view, {}).canvas_cull_mask).toBe(0xffffffff);
    expect(parseSubViewport(view, { canvas_cull_mask: '-1' }).canvas_cull_mask).toBe(0xffffffff);
    expect(parseSubViewport(view, { canvas_cull_mask: '2147483648' }).canvas_cull_mask).toBe(0x80000000);
    expect(parseSubViewport(view, { canvas_cull_mask: '0' }).canvas_cull_mask).toBe(0);
  });

  describe('size', () => {
    it('parses a Vector2i', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {
        size: 'Vector2i(600, 400)',
      });
      expect(result.size).toEqual({ x: 600, y: 400 });
    });

    it('falls back to Godot’s 512x512 default when absent (edge case)', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {});
      expect(result.size).toEqual({ x: 512, y: 512 });
    });

    it('falls back to the default on a malformed literal (error path)', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {
        size: 'Vector2i(nope)',
      });
      expect(result.size).toEqual({ x: 512, y: 512 });
    });
  });

  describe('use_occlusion_culling', () => {
    it('is off by default (viewport.h:321)', () => {
      expect(parseSubViewport(heading('SubViewport', { name: 'V' }), {}).use_occlusion_culling).toBe(false);
    });

    it('reads the flag', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {
        use_occlusion_culling: 'true',
      });
      expect(result.use_occlusion_culling).toBe(true);
    });
  });

  describe('debug_draw', () => {
    const debugDraw = (text?: string) =>
      parseSubViewport(heading('SubViewport', { name: 'V' }), text === undefined ? {} : { debug_draw: text })
        .debug_draw;

    it('is Disabled by default (viewport.h:303)', () => {
      expect(debugDraw()).toBe(DebugDraw.DISABLED);
    });

    it('reads each mode, with the two that 4.7 adds', () => {
      const modes = Array.from({ length: 29 }, (_, mode) => mode);
      expect(modes.map((mode) => debugDraw(String(mode)))).toEqual(modes);
    });

    it('warns and keeps Disabled for a number of no mode (error path)', () => {
      const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
      expect(debugDraw('29')).toBe(DebugDraw.DISABLED);
      expect(warn).toHaveBeenCalledOnce();
      warn.mockRestore();
    });
  });

  describe('world boundary flags', () => {
    it('parses own_world_3d — the flag that hides the 3D subtree from the parent view', () => {
      const on = parseSubViewport(heading('SubViewport', { name: 'V' }), {
        own_world_3d: 'true',
      });
      expect(on.own_world_3d).toBe(true);
    });

    it('defaults own_world_3d to false, so 3D children share the parent World3D', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {});
      expect(result.own_world_3d).toBe(false);
    });

    it('parses disable_3d (which does NOT affect the parent view — measured)', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {
        disable_3d: 'true',
      });
      expect(result.disable_3d).toBe(true);
    });
  });

  describe('SDF settings', () => {
    it('parses sdf_oversize and sdf_scale', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {
        sdf_oversize: '3',
        sdf_scale: '2',
      });
      expect([result.sdf_oversize, result.sdf_scale]).toEqual([3, 2]);
    });

    it('defaults to 120% and 50% (viewport.h:331-332)', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {});
      expect([result.sdf_oversize, result.sdf_scale]).toEqual([1, 1]);
    });

    it('keeps the default for a value past the enum (error path)', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), { sdf_scale: '3' });
      expect(result.sdf_scale).toBe(1);
    });
  });

  describe('render-target properties', () => {
    it('parses render_target_update_mode and render_target_clear_mode', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {
        render_target_update_mode: '4',
        render_target_clear_mode: '2',
      });
      expect(result.render_target_update_mode).toBe(4);
      expect(result.render_target_clear_mode).toBe(2);
    });

    it('defaults update mode to WHEN_VISIBLE (2) and clear mode to ALWAYS (0)', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {});
      expect(result.render_target_update_mode).toBe(2);
      expect(result.render_target_clear_mode).toBe(0);
    });

    it('clamps an out-of-range update mode back to the default (error path)', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {
        render_target_update_mode: '99',
      });
      expect(result.render_target_update_mode).toBe(2);
    });

    it('parses transparent_bg, which decides whether the target clears opaque', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {
        transparent_bg: 'true',
      });
      expect(result.transparent_bg).toBe(true);
    });
  });

  describe('multisampling', () => {
    it('parses msaa_2d, the mode of the 2D buffer', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), { msaa_2d: '3' });
      expect(result.msaa_2d).toBe(3);
    });

    it('defaults msaa_2d to Disabled (viewport.h:309)', () => {
      expect(parseSubViewport(heading('SubViewport', { name: 'V' }), {}).msaa_2d).toBe(0);
    });

    it('falls back to Disabled for an msaa_2d past MSAA_8X (edge case)', () => {
      expect(parseSubViewport(heading('SubViewport', { name: 'V' }), { msaa_2d: '4' }).msaa_2d).toBe(0);
    });
  });

  describe('use_hdr_2d', () => {
    it('parses use_hdr_2d true, the linear half-float canvas', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), { use_hdr_2d: 'true' });
      expect(result.use_hdr_2d).toBe(true);
    });

    it('parses use_hdr_2d false', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), { use_hdr_2d: 'false' });
      expect(result.use_hdr_2d).toBe(false);
    });

    it('defaults use_hdr_2d to false when absent (viewport.h:265)', () => {
      expect(parseSubViewport(heading('SubViewport', { name: 'V' }), {}).use_hdr_2d).toBe(false);
    });
  });

  describe('remaining Viewport properties the corpus authors', () => {
    it('parses them all', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {
        handle_input_locally: 'false',
        msaa_3d: '2',
        use_debanding: 'true',
        screen_space_aa: '1',
        audio_listener_enable_2d: 'true',
        canvas_item_default_texture_filter: '0',
        canvas_item_default_texture_repeat: '2',
        gui_embed_subwindows: 'true',
        size_2d_override: 'Vector2i(320, 240)',
        size_2d_override_stretch: 'true',
      });
      expect(result.handle_input_locally).toBe(false);
      expect(result.msaa_3d).toBe(2);
      expect(result.use_debanding).toBe(true);
      expect(result.screen_space_aa).toBe(1);
      expect(result.audio_listener_enable_2d).toBe(true);
      expect(result.canvas_item_default_texture_filter).toBe(0);
      expect(result.canvas_item_default_texture_repeat).toBe(2);
      expect(result.gui_embed_subwindows).toBe(true);
      expect(result.size_2d_override).toEqual({ x: 320, y: 240 });
      expect(result.size_2d_override_stretch).toBe(true);
    });

    it("keeps the texture defaults for 4.7's PARENT_NODE, which 4.6.3's setters refuse (edge case)", () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {
        canvas_item_default_texture_filter: '4',
        canvas_item_default_texture_repeat: '3',
      });
      expect(result.canvas_item_default_texture_filter).toBe(1);
      expect(result.canvas_item_default_texture_repeat).toBe(0);
    });

    it('applies Godot defaults when every one is absent (edge case)', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {});
      expect(result.handle_input_locally).toBe(true);
      expect(result.msaa_3d).toBe(0);
      expect(result.use_debanding).toBe(false);
      expect(result.screen_space_aa).toBe(0);
      expect(result.audio_listener_enable_2d).toBe(false);
      expect(result.canvas_item_default_texture_filter).toBe(1);
      expect(result.canvas_item_default_texture_repeat).toBe(0);
      expect(result.gui_embed_subwindows).toBe(false);
      expect(result.size_2d_override).toEqual({ x: 0, y: 0 });
      expect(result.size_2d_override_stretch).toBe(false);
    });
  });

  describe('positional shadow atlas', () => {
    it('parses the atlas size and each quadrant subdivision', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {
        positional_shadow_atlas_size: '4096',
        positional_shadow_atlas_quad_0: '1',
        positional_shadow_atlas_quad_3: '6',
      });
      expect(result.positional_shadow_atlas_size).toBe(4096);
      expect(result.positional_shadow_atlas_quad_0).toBe(1);
      expect(result.positional_shadow_atlas_quad_3).toBe(6);
    });

    it('leaves absent keys unset, so the Viewport defaults apply (edge case)', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {});
      expect(result.positional_shadow_atlas_size).toBeUndefined();
      expect(result.positional_shadow_atlas_quad_1).toBeUndefined();
    });

    it('leaves an unreadable size unset (error case)', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {
        positional_shadow_atlas_size: 'large',
      });
      expect(result.positional_shadow_atlas_size).toBeUndefined();
    });
  });

  describe('anisotropic_filtering_level', () => {
    it('reads an authored level, 0 included', () => {
      const parse = (level: string) =>
        parseSubViewport(heading('SubViewport', { name: 'V' }), { anisotropic_filtering_level: level });
      expect(parse('3').anisotropic_filtering_level).toBe(3);
      expect(parse('0').anisotropic_filtering_level).toBe(0);
    });

    it.each(['5', '-1', '99'])('stays absent for level %s, which the enum does not name', (level) => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {
        anisotropic_filtering_level: level,
      });
      expect(result.anisotropic_filtering_level).toBeUndefined();
    });

    it('stays absent when authored not at all, so the project level holds', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {});
      expect(result.anisotropic_filtering_level).toBeUndefined();
    });
  });

  describe('texture_mipmap_bias', () => {
    it('parses an authored bias, a value past the -2..2 hint included (viewport.cpp:4904-4911)', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), { texture_mipmap_bias: '-3.5' });
      expect(result.texture_mipmap_bias).toBe(-3.5);
    });

    it('leaves an absent bias unset, so the viewport takes the project setting (viewport.cpp:5383)', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {});
      expect(result.texture_mipmap_bias).toBeUndefined();
    });

    it('leaves an unreadable bias unset (error case)', () => {
      const result = parseSubViewport(heading('SubViewport', { name: 'V' }), {
        texture_mipmap_bias: 'sharp',
      });
      expect(result.texture_mipmap_bias).toBeUndefined();
    });
  });

  it('handles a heading with no attributes at all (edge case)', () => {
    const result = parseSubViewport({ type: 'node', attributes: {} }, {});
    expect(result.name).toBe('');
    expect(result.parent).toBeUndefined();
    expect(result.size).toEqual({ x: 512, y: 512 });
  });
});
