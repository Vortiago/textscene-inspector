import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { TscnParser } from '../../parser/TscnParser';
import type { TscnNode } from '../../parser/types';
import { fixturesDir, flatten, repoRoot } from '../../parser/testing/parserKit';
import { nodeRegistry } from '../../core/NodeRegistry';
import { Linter } from '../../linter/Linter';
import { nodeComponentRegistry } from '../../r3f/NodeComponentRegistry';
import { errorsOf } from '../../linter/testing/tierLists';
import '../../r3f/nodes'; // side-effect: registers every node's r3f component
import '../../linter/index'; // side-effect: registers every node's linter validators

function parseCMNode(tscn: string): TscnNode {
  const cm = flatten(new TscnParser().parse(tscn)).find((n) => n.type === 'CanvasModulate');
  expect(cm, 'scene should contain a CanvasModulate node').toBeDefined();
  return cm as TscnNode;
}

/** A CanvasModulate(color=extra) governing a white Polygon2D descendant. */
function tintScene(colorLine: string): string {
  return `[gd_scene format=3]

[node name="Root" type="Node2D"]

[node name="CM" type="CanvasModulate" parent="."]
${colorLine}

[node name="Poly" type="Polygon2D" parent="CM"]
polygon = PackedVector2Array(0, 0, 8, 0, 8, 8)
`;
}

function lintErrorCount(raw: string): number {
  return errorsOf(new Linter().lint(raw)).length;
}

// RS::canvas_set_modulate(canvas, color) on ENTER_CANVAS
describe('CanvasModulate slice — behavioral contract (RED until shipped)', () => {
  it('registers CanvasModulate in the node (parser) registry', () => {
    expect(nodeRegistry.getRegistration('CanvasModulate')).toBeTruthy();
  });

  it('parses the CanvasModulate color into a typed {r,g,b,a}', () => {
    // The base-Node fallback keeps `color` as a raw string → RED now.
    const p = parseCMNode(tintScene('color = Color(0.4, 0.6, 0.9, 1)')).properties as Record<string, unknown>;
    const c = p.color as { r: number; g: number; b: number; a: number };
    expect(c?.r).toBeCloseTo(0.4, 5);
    expect(c?.g).toBeCloseTo(0.6, 5);
    expect(c?.b).toBeCloseTo(0.9, 5);
  });

  it('applies the Godot property-ABSENT default (color = white)', () => {
    // .tscn OMITS default-valued props; an omitted color must be white (a no-op tint).
    const p = parseCMNode(tintScene('')).properties as Record<string, unknown>;
    const c = p.color as { r: number; g: number; b: number; a: number };
    expect(c?.r).toBe(1);
    expect(c?.g).toBe(1);
    expect(c?.b).toBe(1);
  });

  it('registers a CanvasModulate r3f component', () => {
    expect(nodeComponentRegistry.get('CanvasModulate')).toBeDefined();
  });

  it('registers a linter validator that REJECTS an invalid color', () => {
    // No validator → an invalid color passes silently and NO gate catches it. Delta
    // isolates the validator from any baseline errors.
    // A float, since COLOR converts from STRING and INT only (variant.cpp:712-719).
    expect(lintErrorCount(tintScene('color = 1.5'))).toBeGreaterThan(
      lintErrorCount(tintScene('color = Color(1, 1, 1, 1)'))
    );
  });

  it('ships a fixture containing a CanvasModulate that the linter passes', () => {
    const dir = fixturesDir();
    const withCM = readdirSync(dir)
      .filter((f) => f.endsWith('.tscn'))
      .filter((f) => readFileSync(resolve(dir, f), 'utf8').includes('type="CanvasModulate"'));
    expect(withCM.length, 'a scenes/fixtures/*.tscn must use CanvasModulate').toBeGreaterThan(0);
    const raw = readFileSync(resolve(dir, withCM[0] as string), 'utf8');
    expect(flatten(new TscnParser().parse(raw)).some((n) => n.type === 'CanvasModulate')).toBe(true);
    const errors = errorsOf(new Linter().lint(raw));
    expect(errors, `fixture ${withCM[0]} lints with errors: ${JSON.stringify(errors)}`).toHaveLength(0);
  });

  it('ships co-located parser + Component render tests for the slice', () => {
    const slice = resolve(repoRoot(), 'packages/textscene-core/src/nodes/2d/canvasmodulate');
    expect(existsSync(resolve(slice, 'parser.test.ts')), 'canvasmodulate/parser.test.ts missing').toBe(true);
    expect(
      existsSync(resolve(slice, 'Component.test.tsx')),
      'canvasmodulate/Component.test.tsx missing'
    ).toBe(true);
  });
});
