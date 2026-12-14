import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generatedMaterialProgram } from '../generatedShader.testkit.js';
import { ShadingLanguageError } from '../language/shadingLanguageError.js';
import { samplersOf } from '../template/programLimits.testkit.js';
import { CANVAS_VARIANTS, specialiseCanvasDraw, transpileCanvasItem } from './transpileCanvas.js';
import { DEFAULT_CANVAS_SHADER } from '../../godot/rendering/defaultCanvasShader.js';

describe('transpileCanvasItem', () => {
  it.each(CANVAS_VARIANTS)("links Godot's default canvas shader into the %s variant", (variant) => {
    const { material } = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw(variant);

    const program = generatedMaterialProgram(material);

    expect(program.vertex).toContain('gl_Position');
    expect(program.fragment).not.toBe('');
  });

  it('refuses a shader of another type with the type it expects', () => {
    expect(() => transpileCanvasItem('shader_type spatial;\n')).toThrow(
      new ShadingLanguageError("expected a shader of 'shader_type canvas_item', found spatial", {
        file: '',
        line: 1,
        column: 1,
      })
    );
  });

  it.each([
    ['', true],
    ['render_mode blend_mix;', true],
    ['render_mode blend_add;', true],
    ['render_mode blend_sub;', true],
    ['render_mode blend_mul;', false],
    ['render_mode blend_premul_alpha;', false],
    ['render_mode blend_disabled;', false],
    ['render_mode light_only;', false],
    ['render_mode unshaded;', false],
    ['void light() { LIGHT.rgb = vec3(dFdx(UV.x)); }', false],
  ] as const)('guards built-in RGB lighting only when zero alpha hides it with "%s"', (code, expected) => {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER + code + '\n').draw('quad');
    specialiseCanvasDraw(draw, { useLighting: true });
    const { fragment } = generatedMaterialProgram(draw.material);
    const guards = fragment.split('\n').filter((line) => /\.[aw] != 0\.0/.test(line));
    expect(guards).toHaveLength(expected ? 1 : 0);
  });

  it('samples the light atlas and the shadow atlas once the draw is lit', () => {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad');
    const unlit = samplersOf(generatedMaterialProgram(draw.material).fragment);

    specialiseCanvasDraw(draw, { useLighting: true });

    expect(samplersOf(generatedMaterialProgram(draw.material).fragment)).toBe(unlit + 2);
  });

  it('reads light_array from a uniform block of the lights a render holds, a row a light, fetching no texel', () => {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER, { canvasLights: 64 }).draw('quad');
    specialiseCanvasDraw(draw, { useLighting: true });
    const { fragment } = generatedMaterialProgram(draw.material);

    expect([fragment.includes('texelFetch'), /BlockRow8 nodeUniform\d+\[64\]/.test(fragment)]).toEqual([
      false,
      true,
    ]);
  });

  it("passes a lit rect draw's light list through no instance varying", () => {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad');
    specialiseCanvasDraw(draw, { useLighting: true });
    const { vertex, fragment } = generatedMaterialProgram(draw.material);

    expect([vertex, fragment].map((stage) => /varying_C\b/.test(stage))).toEqual([false, false]);
  });

  it("holds the light list and its flags in a rect draw's Params, as the attributes variant does", () => {
    const { uniforms } = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad');

    expect([uniforms.has('params.flags'), uniforms.has('params.lights')]).toEqual([true, true]);
  });

  it.each(
    (['quad', 'attributes', 'attributes_points', 'attributes_lines'] as const).flatMap((variant) => [
      [variant, false],
      [variant, true],
    ])
  )(
    "reads no uniform of three's per-object group in the %s variant, lit %s: Godot binds nothing per draw past its push constant",
    (variant, useLighting) => {
      const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw(variant);
      specialiseCanvasDraw(draw, { useLighting });

      const { vertex, fragment } = generatedMaterialProgram(draw.material);
      expect(vertex + fragment).not.toMatch(/uniform object\b/);
    }
  );

  it("reads the screen texture's place in the target from no uniform of three's per-object group", () => {
    const readsScreen =
      'shader_type canvas_item;\nuniform sampler2D screen : hint_screen_texture;\n' +
      'void fragment() { COLOR = texture(screen, SCREEN_UV) * FRAGCOORD.x; }\n';
    const draw = transpileCanvasItem(readsScreen).draw('quad');

    expect(generatedMaterialProgram(draw.material).fragment).not.toMatch(/uniform object\b/);
  });

  it('keeps the msdf and lcd bits of the packed word when it sets lighting', () => {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad');
    const packed = draw.specialisations.get('pso_sc_packed_0')!;
    packed.value = 0b110;

    specialiseCanvasDraw(draw, { useLighting: true });

    expect(packed.value).toBe(0b111);
  });

  it('reads the unlit samplers again once the draw is unlit again', () => {
    const draw = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad');
    const unlit = samplersOf(generatedMaterialProgram(draw.material).fragment);
    specialiseCanvasDraw(draw, { useLighting: true });

    specialiseCanvasDraw(draw, { useLighting: false });

    expect(samplersOf(generatedMaterialProgram(draw.material).fragment)).toBe(unlit);
  });

  it('refuses a draw whose template has no packed specialisation', () => {
    const draw = { ...transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad'), specialisations: new Map() };

    expect(() => specialiseCanvasDraw(draw, { useLighting: true })).toThrow(
      'expected the specialisation constant pso_sc_packed_0 in the canvas template, found none'
    );
  });

  it('binds one placeholder for a texture no caller sets, so two items of a canvas bind the same textures', () => {
    const first = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad');
    const second = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad');

    expect(first.textures.get('sdf_texture')!.value).toBe(second.textures.get('sdf_texture')!.value);
  });

  it("blends as Godot's blend_mix and culls no face, as Godot's canvas pipeline does", () => {
    const { material } = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad');

    expect([material.blending, material.transparent, material.side, material.forceSinglePass]).toEqual([
      THREE.NormalBlending,
      true,
      THREE.DoubleSide,
      true,
    ]);
  });

  it("draws with no depth test and no depth write, as Godot's canvas pipeline does", () => {
    const { material } = transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('quad');

    expect([material.depthTest, material.depthWrite]).toEqual([false, false]);
  });

  it('builds one material for each variant, however often it is asked for', () => {
    const item = transpileCanvasItem(DEFAULT_CANVAS_SHADER);

    expect(item.draw('attributes')).toBe(item.draw('attributes'));
  });

  it("samples TEXTURE with the item's sampler, as Godot's compiler pairs them", () => {
    const shader = 'shader_type canvas_item;\nvoid fragment() { COLOR = texture(TEXTURE, UV).bgra; }\n';

    const { material } = transpileCanvasItem(shader).draw('quad');

    expect(generatedMaterialProgram(material).fragment).toContain('texture(');
  });

  it('names the custom arrays a shader reads, which its draws bind', () => {
    const readsCustom1 = 'shader_type canvas_item;\nvoid vertex() { COLOR = CUSTOM1; }\n';

    expect([
      transpileCanvasItem(readsCustom1).draw('attributes').customsRead,
      transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('attributes').customsRead,
    ]).toEqual([[1], []]);
  });

  it('moves the corners of the lines variant across their line, and no other variant', () => {
    const item = transpileCanvasItem(DEFAULT_CANVAS_SHADER);

    expect(
      [item.draw('attributes_lines'), item.draw('attributes')].map((d) => d.drawsRectangularLines)
    ).toEqual([true, false]);
  });

  describe("points at the shader's POINT_SIZE", () => {
    const SIZED = 'shader_type canvas_item;\nvoid vertex() { POINT_SIZE = 6.0; }\n';

    it('emulates the points of a points variant when the shader names POINT_SIZE', () => {
      const item = transpileCanvasItem(SIZED);

      expect(
        [item.draw('attributes_points'), item.draw('primitive_points')].map((d) => d.emulatesPoints)
      ).toEqual([true, true]);
    });

    it("draws three's points for a shader that leaves POINT_SIZE, and no quads for a variant of no points", () => {
      expect([
        transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('attributes_points').emulatesPoints,
        transpileCanvasItem(SIZED).draw('attributes').emulatesPoints,
      ]).toEqual([false, false]);
    });

    it('builds every variant of triangles for a shader that writes POINT_SIZE', () => {
      const item = transpileCanvasItem(SIZED);

      expect(
        (['quad', 'ninepatch', 'primitive', 'attributes'] as const).map(
          (variant) => generatedMaterialProgram(item.draw(variant).material).vertex.length > 0
        )
      ).toEqual([true, true, true, true]);
    });

    it('builds the lines variant, whose other line end runs the vertex stage again', () => {
      const draw = transpileCanvasItem(SIZED).draw('attributes_lines');

      expect(generatedMaterialProgram(draw.material).vertex).toContain('gl_Position');
    });

    it("sizes the emulated points from the shader's POINT_SIZE, where three's points take none", () => {
      const emulated = generatedMaterialProgram(
        transpileCanvasItem(SIZED).draw('attributes_points').material
      );
      const native = generatedMaterialProgram(
        transpileCanvasItem(DEFAULT_CANVAS_SHADER).draw('attributes_points').material
      );

      expect([
        emulated.vertex.includes('godot_point_size'),
        native.vertex.includes('godot_point_size'),
      ]).toEqual([true, false]);
    });
  });
});

describe('the program key of a canvas item material', () => {
  const keyOf = (draw: ReturnType<ReturnType<typeof transpileCanvasItem>['draw']>) =>
    draw.material.customProgramCacheKey();
  const quadOf = (source = DEFAULT_CANVAS_SHADER, options = {}) =>
    transpileCanvasItem(source, options).draw('quad');

  it('is one key for two items of one shader, so their draws share one compiled program', () => {
    expect(keyOf(quadOf())).toBe(keyOf(quadOf()));
  });

  it('differs for another variant, whose defines change the code', () => {
    const item = transpileCanvasItem(DEFAULT_CANVAS_SHADER);
    expect(keyOf(item.draw('quad'))).not.toBe(keyOf(item.draw('attributes')));
  });

  it('differs for another text', () => {
    const tinted = 'shader_type canvas_item;\nvoid fragment() {\n\tCOLOR.r = 0.5;\n}\n';
    expect(keyOf(quadOf())).not.toBe(keyOf(quadOf(tinted)));
  });

  it('differs for a target of linear colours, whose uniforms convert', () => {
    expect(keyOf(quadOf())).not.toBe(keyOf(quadOf(DEFAULT_CANVAS_SHADER, { usesLinearColors: true })));
  });

  it('differs once one of two items is lit, as the lit variant reads the lights', () => {
    const lit = quadOf();
    specialiseCanvasDraw(lit, { useLighting: true });
    expect(keyOf(lit)).not.toBe(keyOf(quadOf()));
  });
});
