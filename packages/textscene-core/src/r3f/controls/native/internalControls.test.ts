/** The internal Controls module: what a class registers, built once for each parent and theme. */
import { skippedPast } from './testing/composedPlacement';
import { describe, expect, it } from 'vitest';
import { nativeTheme } from './nativeTheme';
import { TRANSFORM2D_IDENTITY } from '../../../godot/math/transform2d';
import { controlNode, solveNode } from './testing/solveNode';
import { controlProps, sortableView, type SolveNode, type ThemedIconRef } from './solveTree';
import {
  builtIconRequests,
  internalControlNode,
  internalControlsOf,
  registerInternalControls,
} from './internalControls';
import { controlSolverRegistry, themedSlotRequests } from './solverRegistry';

const THEME = nativeTheme(1);

registerInternalControls(
  'HostWithInternals',
  () => [
    { mode: 'front', spec: { type: 'Label', name: 'Front', properties: { name: 'Front' } } },
    {
      mode: 'back',
      spec: {
        type: 'HBoxContainer',
        name: 'Row',
        properties: { name: 'Row' },
        children: [{ type: 'Button', name: 'Ok', properties: { name: 'Ok' } }],
      },
    },
  ],
  () => new Map(),
  { builtIconTypes: ['Label', 'Panel'] }
);

const PUSHED_COLOR = { r: 0.25, g: 0.5, b: 0.75, a: 1 };

registerInternalControls(
  'HostThatPushes',
  () => [
    {
      mode: 'front',
      spec: {
        type: 'LineEdit',
        name: 'Field',
        properties: { name: 'Field' },
        variation: 'InnerField',
        pushed: { colors: { font_color: PUSHED_COLOR }, fontSizes: { font_size: 28 } },
      },
    },
  ],
  () => new Map()
);

const VENDORED_GRABBER = 'data:image/svg+xml;base64,PHN2Zy8+';
const THEMED_GRABBER: ThemedIconRef = {
  ref: 'ExtResource("1")',
  resources: solveNode().resources,
  isHeldLocally: false,
};

/** What the parent draws on its slider through the `draw` signal. */
function ParentDraw() {
  return null;
}

registerInternalControls(
  'HostThatDraws',
  () => [
    {
      mode: 'front',
      spec: {
        type: 'HSlider',
        name: 'Slider',
        properties: { name: 'Slider' },
        icons: { grabber: THEMED_GRABBER, tick: THEMED_GRABBER },
        pushed: { defaultIcons: { grabber: VENDORED_GRABBER } },
        draws: ParentDraw,
      },
    },
  ],
  () => new Map()
);

function host(type: string): SolveNode {
  return { ...solveNode(), path: 'Root/Host', node: controlNode('Host', type) };
}

describe('internalControlsOf', () => {
  it('builds one list for a parent and the sortable view its layout gets, whose promoted child is dropped', () => {
    const promoted = {
      ...solveNode(),
      path: 'Root/Host/Promoted',
      node: controlNode('Promoted', 'Control'),
      skippedItems: skippedPast(TRANSFORM2D_IDENTITY),
    };
    const parent = { ...host('HostWithInternals'), children: [promoted] };
    expect(sortableView(parent)).not.toBe(parent);
    expect(internalControlsOf(sortableView(parent), THEME)).toBe(internalControlsOf(parent, THEME));
  });

  it('builds one list for each parent and theme', () => {
    const parent = host('HostWithInternals');
    expect(internalControlsOf(parent, THEME)).toBe(internalControlsOf(parent, THEME));
    expect(internalControlsOf(parent, nativeTheme(2))).not.toBe(internalControlsOf(parent, THEME));
  });

  it('gives a class that registers none an empty list', () => {
    expect(internalControlsOf(host('Panel'), THEME)).toEqual([]);
  });

  it('keeps the mode each entry is registered with', () => {
    const modes = internalControlsOf(host('HostWithInternals'), THEME).map(({ mode }) => mode);
    expect(modes).toEqual(['front', 'back']);
  });

  it('puts each internal Control at its parent path, then @ and its name', () => {
    const [, row] = internalControlsOf(host('HostWithInternals'), THEME);
    expect(row!.node.path).toBe('Root/Host/@Row');
    expect(row!.node.children.map((child) => child.path)).toEqual(['Root/Host/@Row/@Ok']);
  });
});

describe('the theme icons of a Control the class builds', () => {
  const labelIcons: Record<string, ThemedIconRef> = { tick: THEMED_GRABBER, unread: THEMED_GRABBER };
  controlSolverRegistry.registerTextureSlots('Label', (_node, icons = {}) => [
    { key: 'unthemed', ref: '' },
    ...themedSlotRequests(['tick', 'dot'], icons),
  ]);
  const requests = builtIconRequests('HostWithInternals', (type) => (type === 'Label' ? labelIcons : {}));
  const undeclared = { type: 'Label', name: 'L', properties: {} };

  it('asks for each icon the theme gives that the type itself asks for', () => {
    expect(requests.map(({ key }) => key)).toEqual(['built:Label:tick']);
  });

  it('asks for nothing without a theme', () => {
    expect(builtIconRequests('HostWithInternals', () => ({}))).toEqual([]);
  });

  it('asks for nothing for a class that declares no such type, and for one that builds no Control', () => {
    expect(builtIconRequests('HostThatPushes', () => labelIcons)).toEqual([]);
    expect(builtIconRequests('Label', () => labelIcons)).toEqual([]);
  });

  it('refuses a type with a texture slot that its class does not declare', () => {
    expect(() => internalControlNode(host('HostThatPushes'), undeclared)).toThrow(
      'expected HostThatPushes to declare Label in builtIconTypes, found []'
    );
  });

  it('takes an undeclared type that has a variation, or whose parent gives its sizes', () => {
    const parent = host('HostThatPushes');
    expect(() => internalControlNode(parent, { ...undeclared, variation: 'Inner' })).not.toThrow();
    expect(() => internalControlNode(parent, { ...undeclared, textureSlots: {} })).not.toThrow();
  });

  it('gives the Control the sizes by icon name, and those the spec sets over them', () => {
    const size = { x: 40, y: 10 };
    const parent = { ...host('HostWithInternals'), textureSlots: { [requests[0]!.key]: size, other: size } };
    expect(internalControlsOf(parent, THEME)[0]!.node.textureSlots).toEqual({ tick: size });
    const spec = { type: 'Label', name: 'L', properties: {}, textureSlots: { tick: { x: 1, y: 1 } } };
    expect(internalControlNode(parent, spec).textureSlots).toEqual({ tick: { x: 1, y: 1 } });
  });

  it('gives a Control with a variation none, as its icons can differ', () => {
    const parent = { ...host('HostThatPushes'), textureSlots: { 'built:LineEdit:clear': { x: 9, y: 9 } } };
    expect(internalControlsOf(parent, THEME)[0]!.node.textureSlots).toEqual({});
  });
});

describe('the internal Controls of a Control promoted past a Node2D', () => {
  const owner = {
    ...host('HostWithInternals'),
    skippedItems: skippedPast({ ...TRANSFORM2D_IDENTITY, tx: 40 }),
  };
  const builtTree = (node: SolveNode): SolveNode[] => [node, ...node.children.flatMap(builtTree)];

  it('skip no transform at any level, as no Node2D stands between them and their owner (canvas_item.cpp:565-571)', () => {
    const built = internalControlsOf(owner, THEME).flatMap(({ node }) => builtTree(node));
    expect(built.map((node) => node.skippedItems)).toEqual([null, null, null]);
  });
});

describe('a built internal Control', () => {
  const [field] = internalControlsOf(host('HostThatPushes'), THEME);

  it('takes an item its parent pushes over its own lookup', () => {
    expect(field!.node.colors.font_color).toEqual(PUSHED_COLOR);
  });

  it('keeps its own lookup for an item its parent does not push', () => {
    expect(field!.node.colors.font_uneditable_color).toBeDefined();
  });

  it('carries a pushed font size as its theme_override_font_sizes entry', () => {
    expect(controlProps(field!.node).themeOverrideFontSizes).toEqual({ font_size: 28 });
  });

  it("builds a Control with no scene line's defaults under its own name", () => {
    expect(controlProps(field!.node)).toMatchObject({ name: 'Field', zIndex: 0, lightMask: 1 });
  });

  it('carries the variation its constructor sets as its theme_type_variation', () => {
    expect(controlProps(field!.node).themeTypeVariation).toBe('InnerField');
  });
});

describe('an internal Control its parent draws on', () => {
  const [slider] = internalControlsOf(host('HostThatDraws'), THEME);

  it('carries what the parent draws through its draw signal (canvas_item.cpp:148-149)', () => {
    expect(slider!.node.draws).toBe(ParentDraw);
  });

  it('has nothing drawn on it by default', () => {
    const [field] = internalControlsOf(host('HostThatPushes'), THEME);
    expect(field!.node.draws).toBeUndefined();
  });

  it('carries a pushed default icon, which hides the themed icon of that name', () => {
    expect(slider!.node.defaultIcons).toEqual({ grabber: VENDORED_GRABBER });
    expect(slider!.node.icons.grabber).toBeUndefined();
    expect(slider!.node.icons.tick).toEqual(THEMED_GRABBER);
  });
});
