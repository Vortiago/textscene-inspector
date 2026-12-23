import { describe, expect, it } from 'vitest';
import type { ControlProperties } from '../../../nodes/2d/ui/control/types';
import { atFirstMeasure, isMeasuredOutOfTree, offsetExtent, outOfTree, withProjectTheme } from './outOfTree';
import { nativeTheme } from './nativeTheme';
import { defineShare } from './solveHandoff';
import type { SolveNode } from './solveTree';
import { themedControl } from './testing/solveNode';
import { themeResource } from './testing/themeResource';

const ICON = { icon: { x: 16, y: 16 } };

function control(
  path: string,
  properties: Partial<ControlProperties> & { text?: string } = {},
  fields: Partial<SolveNode> = {}
): SolveNode {
  return themedControl(path, 'Button', properties, fields);
}

describe('offsetExtent', () => {
  it('is the distance between the offsets of each axis', () => {
    const offsets = { offsetLeft: 20, offsetTop: 10, offsetRight: 260, offsetBottom: 50 };
    expect(offsetExtent(control('C', offsets))).toEqual({ x: 240, y: 40 });
  });

  it('counts an offset that is not set as 0', () => {
    expect(offsetExtent(control('C', { offsetRight: 30 }))).toEqual({ x: 30, y: 0 });
    expect(offsetExtent(control('C'))).toEqual({ x: 0, y: 0 });
  });

  it('is negative where the offsets are inside out', () => {
    expect(offsetExtent(control('C', { offsetLeft: 10, offsetRight: -10 }))).toEqual({ x: -20, y: 0 });
  });
});

describe('isMeasuredOutOfTree', () => {
  it.each<Partial<ControlProperties>>([
    { offsetTop: 1 },
    { growHorizontal: 0 },
    { growVertical: 2 },
    { layoutMode: 0 },
    { layoutMode: 1, anchorsPreset: 15 },
  ])('holds for %o', (properties) => {
    expect(isMeasuredOutOfTree(control('C', properties))).toBe(true);
  });

  it.each<Partial<ControlProperties>>([
    {},
    { offsetLeft: 0, growHorizontal: 1, growVertical: 1 },
    { layoutMode: 2 },
    { layoutMode: 2, anchorsPreset: 15 },
    { layoutMode: 1, anchorsPreset: -1 },
  ])('is false for %o', (properties) => {
    expect(isMeasuredOutOfTree(control('C', properties))).toBe(false);
  });

  // `control.cpp:813`
  it('is false for an anchor alone, which sizes nothing out of the tree', () => {
    expect(isMeasuredOutOfTree(control('C', { anchorRight: 1, anchorBottom: 1 }))).toBe(false);
  });
});

describe('withProjectTheme', () => {
  it('drops the overrides and the variation of the node, and keeps its other properties', () => {
    const n = control('C', {
      themeOverrideFontSizes: { font_size: 30 },
      themeTypeVariation: 'Flat',
      text: 'a',
    });
    const { properties } = withProjectTheme(n).node;
    expect(properties).toMatchObject({ text: 'a' });
    expect(properties).toMatchObject({ themeOverrideFontSizes: undefined, themeTypeVariation: undefined });
  });

  it('drops the Themes above the node', () => {
    const n = control('C', {}, { themeChain: [themeResource({ defaultFontSize: 30 })] });
    expect(withProjectTheme(n).themeChain).toEqual([]);
  });

  it('reads the theme items of the type again', () => {
    const themed = control('C');
    const { styleBoxes, constants } = withProjectTheme({ ...themed, styleBoxes: {}, constants: {} });
    expect(styleBoxes).toEqual(themed.styleBoxes);
    expect(constants).toEqual(themed.constants);
  });
});

describe('withProjectTheme on a node of the project theme', () => {
  it('gives the node itself', () => {
    const n = control('C', { text: 'a' });
    expect(withProjectTheme(n)).toBe(n);
  });

  it.each<[string, Partial<ControlProperties>, Partial<SolveNode>]>([
    ['a variation', { themeTypeVariation: 'Flat' }, {}],
    ['a font size of its own', { themeOverrideFontSizes: { font_size: 16 } }, {}],
    ['a Theme above it', {}, { themeChain: [themeResource({})] }],
    ['a constant of its own', {}, { constants: { h_separation: 99 } }],
  ])('gives a copy for %s', (_what, properties, fields) => {
    const n = control('C', properties, fields);
    expect(withProjectTheme(n)).not.toBe(n);
  });
});

describe('atFirstMeasure', () => {
  it('keeps the properties of a Control that a minimum size reads', () => {
    const properties = { customMinimumSize: { x: 5, y: 6 }, visible: false, topLevel: true };
    expect(atFirstMeasure(control('C', properties)).node.properties).toEqual({ name: 'C', ...properties });
  });

  it('drops the properties of the type itself', () => {
    expect(atFirstMeasure(control('C', { text: 'a' })).node.properties).not.toHaveProperty('text');
  });

  it('drops the children', () => {
    expect(atFirstMeasure(control('C', {}, { children: [control('C/D')] })).children).toEqual([]);
  });

  it('drops each resource that a property of the type names', () => {
    const labelSettings = {} as SolveNode['labelSettings'];
    const labelSettingsFont = {} as SolveNode['labelSettingsFont'];
    const loaded = { textureSize: ICON.icon, textureSlots: ICON, labelSettings, labelSettingsFont };
    expect(atFirstMeasure(control('C', {}, loaded))).toMatchObject({
      textureSize: null,
      textureSlots: {},
      labelSettings: null,
      labelSettingsFont: null,
    });
  });
});

describe('outOfTree', () => {
  it('hides the node and each node below it, which wait to enter the tree', () => {
    const waiting = outOfTree(control('C', {}, { children: [control('C/D')] }));
    expect([waiting, ...waiting.children]).toMatchObject([
      { path: 'C', isOutOfTree: true, parentVisibleInTree: false },
      { path: 'C/D', isOutOfTree: true, parentVisibleInTree: false },
    ]);
  });

  // `control.cpp:1678`
  it('holds a node that a layout property measured at that measure', () => {
    const waiting = outOfTree(control('C', { offsetRight: 9, text: 'a' }, { children: [control('C/D')] }));
    expect(waiting.children).toEqual([]);
    expect(waiting.node.properties).not.toHaveProperty('text');
  });

  it('gives one object for one node, and leaves a node that waits already as it is', () => {
    const n = control('C');
    expect(outOfTree(n)).toBe(outOfTree(n));
    expect(outOfTree(outOfTree(n))).toBe(outOfTree(n));
  });

  it('shares what the node computes, unless the project theme gives other items', () => {
    const share = defineShare((n) => ({ path: n.path }));
    const theme = nativeTheme(1);
    const plain = control('C');
    const themed = control('T', { themeOverrideFontSizes: { font_size: 30 } });
    expect(share(outOfTree(plain), theme)).toBe(share(plain, theme));
    expect(share(outOfTree(themed), theme)).not.toBe(share(themed, theme));
  });
});
