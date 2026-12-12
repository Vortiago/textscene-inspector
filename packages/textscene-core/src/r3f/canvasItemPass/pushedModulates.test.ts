import { describe, expect, it } from 'vitest';
import { TscnParser } from '../../parser/TscnParser';
import { liveTreeOf } from '../liveSceneTree';
import { contextOver, runPass } from '../liveSceneTree.testkit';
import { canvasItemPass } from './canvasItemPass';
import { withPushedModulates } from './pushedModulates';
import { inheritedAlong } from './inheritedCanvasState';
import { CHAIN_START } from './canvasItemPass';
import '../nodes/index';
import '../controls/index';

const SCENE = `[gd_scene format=3]

[node name="Root" type="Node2D"]
modulate = Color(0.8, 1, 1, 1)

[node name="Mid" type="Node2D" parent="."]
modulate = Color(0.5, 0.5, 0.5, 1)

[node name="Leaf" type="Polygon2D" parent="Mid"]
`;

function results() {
  const main = new TscnParser().parse(SCENE);
  return runPass(canvasItemPass, liveTreeOf(main.nodes, contextOver(main, {})));
}

describe('withPushedModulates', () => {
  it('folds a pushed modulate in place of the authored one, down the chain of the giver', () => {
    const pass = results();
    const inherited = pass.get('Root/Mid')!.inherited;
    const pushed = new Map([['Root/Mid', { r: 1, g: 1, b: 1, a: 0.25 }]]);

    expect(withPushedModulates(pass, 'Root/Mid', inherited, pushed).modulate).toEqual({
      r: 0.8,
      g: 1,
      b: 1,
      a: 0.25,
    });
  });

  it('folds a pushed modulate on an item further up the chain', () => {
    const pass = results();
    const pushed = new Map([['Root', { r: 0, g: 1, b: 1, a: 1 }]]);

    expect(withPushedModulates(pass, 'Root/Mid', pass.get('Root/Mid')!.inherited, pushed).modulate.r).toBe(0);
  });

  it('lifts the cull of an authored alpha 0 that an animation pushes back to 1', () => {
    const pass = results();
    const transparent = { r: 1, g: 1, b: 1, a: 0 };
    const culled = { ...pass.get('Root/Mid')!.inherited, isCulled: true, modulate: transparent };
    const pushed = new Map([['Root/Mid', { r: 1, g: 1, b: 1, a: 1 }]]);

    expect(withPushedModulates(pass, 'Root/Mid', culled, pushed).isCulled).toBe(false);
  });

  it('keeps an item culled below a pushed alpha under 0.007, though a later link lifts the product', () => {
    const pass = results();
    const pushed = new Map([
      ['Root', { r: 1, g: 1, b: 1, a: 0.005 }],
      ['Root/Mid', { r: 1, g: 1, b: 1, a: 2 }],
    ]);

    expect(withPushedModulates(pass, 'Root/Mid', pass.get('Root/Mid')!.inherited, pushed).isCulled).toBe(
      true
    );
  });

  it('hands back the inherited state itself where no item of the chain has a pushed modulate', () => {
    const pass = results();
    const inherited = pass.get('Root/Mid')!.inherited;

    expect(withPushedModulates(pass, 'Root/Mid', inherited, new Map())).toBe(inherited);
    expect(withPushedModulates(pass, 'Root/Mid', inherited, new Map([['Other', inherited.modulate]]))).toBe(
      inherited
    );
  });
});

describe('inheritedAlong with pushed modulates', () => {
  it("folds a link's pushed modulate in place of its authored one", () => {
    const pass = results();
    const links = ['Root', 'Root/Mid'].map((path) => ({
      fields: pass.get(path)!.fields,
      resources: pass.get(path)!.resources,
      path,
    }));
    const pushed = new Map([['Root/Mid', { r: 1, g: 1, b: 1, a: 0.25 }]]);

    expect(inheritedAlong({ links, startsChain: true }, CHAIN_START, pushed).modulate).toEqual({
      r: 0.8,
      g: 1,
      b: 1,
      a: 0.25,
    });
  });
});
