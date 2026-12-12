import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DOF_BOKEH_QUALITY_SCALE,
  DofBlurQuality,
  DofBokehShape,
  PRACTICAL_DOF_DEFAULTS,
  type DofBlur,
  type DofBokeh,
} from '../../godot/rendering/environment/depthOfField.js';
import { BokehDof, type DofView } from './bokehDof.js';

interface Pass {
  readonly mode: string;
  readonly values: Record<string, unknown>;
  readonly size: readonly [number, number];
}

const passes = vi.hoisted((): Pass[] => []);

vi.mock('./effectDispatch.js', () => ({
  effectDispatch: (_template: string, defines: string) => () => ({
    run: (_gl: unknown, _groups: unknown, values: Record<string, unknown>, output: Pass) =>
      passes.push({ mode: /MODE_(\w+)/.exec(defines)![1]!, values, size: output.size }),
  }),
}));

const RENDERER = {} as THREE.WebGLRenderer;
const FRAME = { texture: new THREE.Texture(), width: 64, height: 32 };
const VIEW: DofView = { depth: new THREE.Texture(), zNear: 0.05, zFar: 4000, isOrthogonal: false };
const FAR: DofBlur = { ...PRACTICAL_DOF_DEFAULTS, farEnabled: true, farDistance: 8, farTransition: 6 };

function draw(bokeh: Partial<DofBokeh>, blur: DofBlur = FAR, view: DofView = VIEW): Pass[] {
  const shape: DofBokeh = { shape: DofBokehShape.HEXAGON, quality: DofBlurQuality.LOW, usesJitter: false };
  new BokehDof().draw(RENDERER, FRAME, blur, { ...shape, ...bokeh }, view);
  return passes;
}

const modes = (drawn: Pass[]) => drawn.map((pass) => pass.mode);

beforeEach(() => {
  passes.length = 0;
});

describe('BokehDof passes', () => {
  it('blurs a hexagon at Low in two half-size passes at half the blur size, then composites', () => {
    const drawn = draw({});
    expect(modes(drawn)).toEqual(['GEN_BLUR_SIZE', 'BOKEH_HEXAGONAL', 'BOKEH_HEXAGONAL', 'COMPOSITE_BOKEH']);
    expect([drawn[1]!.size, drawn[1]!.values['params.blur_size']]).toEqual([[32, 16], FAR.amount * 32]);
  });

  it('blurs a box at Medium in two full-size passes and no composite (bokeh_dof.cpp:186)', () => {
    const drawn = draw({ shape: DofBokehShape.BOX, quality: DofBlurQuality.MEDIUM });
    expect(modes(drawn)).toEqual(['GEN_BLUR_SIZE', 'BOKEH_BOX', 'BOKEH_BOX']);
    expect(drawn.slice(1).map((pass) => [pass.size, pass.values['params.second_pass']])).toEqual([
      [[64, 32], false],
      [[64, 32], true],
    ]);
  });

  it("gathers a circle at High in one half-size pass at High's step (bokeh_dof.cpp:253)", () => {
    const drawn = draw({ shape: DofBokehShape.CIRCLE, quality: DofBlurQuality.HIGH });
    expect(modes(drawn)).toEqual(['GEN_BLUR_SIZE', 'BOKEH_CIRCULAR', 'COMPOSITE_BOKEH']);
    expect([drawn[1]!.size, drawn[1]!.values['params.blur_scale']]).toEqual([
      [32, 16],
      DOF_BOKEH_QUALITY_SCALE[DofBlurQuality.HIGH],
    ]);
  });
});

describe('BokehDof blur sizes (bokeh_dof.cpp:66-99)', () => {
  it('grows the far blur from its distance to its distance plus the transition', () => {
    const { values } = draw({})[0]!;
    expect([
      values['params.blur_far_begin'],
      values['params.blur_far_end'],
      values['params.blur_size_far'],
    ]).toEqual([8, 14, FAR.amount * 64]);
  });

  it('ends the near blur its transition in front of its distance', () => {
    const near = { ...PRACTICAL_DOF_DEFAULTS, nearEnabled: true, nearDistance: 6, nearTransition: 2 };
    const { values } = draw({}, near)[0]!;
    expect([
      values['params.blur_near_active'],
      values['params.blur_near_begin'],
      values['params.blur_near_end'],
    ]).toEqual([true, 6, 4]);
  });

  it('asks for the physical blur at a fixed size of 32 for negative transitions (edge case)', () => {
    const physical = { ...FAR, nearEnabled: true, nearTransition: -1, farTransition: -1 };
    const { values } = draw({}, physical)[0]!;
    expect([
      values['params.use_physical_far'],
      values['params.use_physical_near'],
      values['params.blur_size'],
    ]).toEqual([true, true, 32]);
  });

  it("reads an orthogonal camera's depth as linear", () => {
    const { values } = draw({}, FAR, { ...VIEW, isOrthogonal: true })[0]!;
    expect(values['params.orthogonal']).toBe(true);
  });
});
