/**
 * The derived base-type table, and the guard that the committed artifact is current.
 * `nodeBaseTypes.generated.ts` is checked in because CI has no Godot to regenerate it, so a
 * catalog that gains a node without a re-run leaves its chain missing while every other test
 * passes. The committed-output cases re-derive from the same catalog and compare.
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  deriveBaseTypes,
  deriveResourceTypeExclusions,
  CLASS_LIST_OUT,
  EXCLUSIONS_OUT,
  OUT,
  PROPERTIES_OUT,
  releaseOf,
  setterlessProperties,
  RESOURCE_OUT,
  renderFromCatalog,
  renderFromClassList,
  renderFromExclusionCaptures,
  renderFromNodeDefaultCaptures,
  renderFromVariantPropertyCaptures,
  renderFromPropertyCaptures,
  renderFromResourceBases,
  renderFromTypedCollectionCaptures,
  TYPED_COLLECTIONS_OUT,
  VARIANT_PROPERTIES_OUT,
  NODE_DEFAULTS_MODULE_OUT,
  PROPERTY_METHODS_MODULE_OUT,
  renderFromPropertyMethodCaptures,
  DOUBLE_PROPERTIES_MODULE_OUT,
  renderFromDoublePropertyCaptures,
  INT_WIDTHS_MODULE_OUT,
  renderFromIntWidthCaptures,
} from './build-node-base-types.mjs';
import { doublePropertiesFromApi, intWidthsFromApi } from './build-node-catalog/classdb.mjs';
import { RESOURCE_CLASSES } from './build-node-catalog/extraClasses.mjs';
import { PROPS_OUT, RESOURCE_BASES_OUT, RESOURCE_PROPS_OUT } from './build-node-catalog/paths.mjs';

describe('deriveResourceTypeExclusions', () => {
  const row = (name, hint, hint_string) => ({ name, type: 24, hint, hint_string });

  it('keeps only the resource slots whose hint excludes a class, under the class that declares them', () => {
    const properties = {
      Light3D: [row('light_projector', 17, 'Texture2D,-AtlasTexture'), row('light_energy', 1, '0,16')],
      MeshInstance3D: [row('mesh', 17, 'Mesh')],
    };
    expect(deriveResourceTypeExclusions(properties, { MeshInstance3D: 'Node3D' })).toEqual({
      Light3D: { light_projector: 'Texture2D,-AtlasTexture' },
    });
  });

  it('keeps a nearer declaration of an excluding slot, so its hint wins the walk', () => {
    const properties = {
      Light3D: [row('light_projector', 17, 'Texture2D,-AtlasTexture')],
      OmniLight3D: [row('light_projector', 17, 'Texture2D'), row('omni_range', 3, '')],
    };
    expect(deriveResourceTypeExclusions(properties, { OmniLight3D: 'Light3D' })).toEqual({
      Light3D: { light_projector: 'Texture2D,-AtlasTexture' },
      OmniLight3D: { light_projector: 'Texture2D' },
    });
  });

  it('writes no hint string for a nearer declaration under another hint', () => {
    const properties = {
      Light3D: [row('light_projector', 17, 'Texture2D,-AtlasTexture')],
      OmniLight3D: [row('light_projector', 1, '-10,10')],
    };
    expect(deriveResourceTypeExclusions(properties, { OmniLight3D: 'Light3D' }).OmniLight3D).toEqual({
      light_projector: '',
    });
  });
});

describe('setterlessProperties', () => {
  it('lists each row the capture marks as bound with no setter, by class', () => {
    const rows = {
      ShapeCast2D: [
        { name: 'collision_result', type: 28, hint: 0, hint_string: '', has_setter: false },
        { name: 'margin', type: 3, hint: 0, hint_string: '' },
      ],
      Node2D: [{ name: 'position', type: 5, hint: 0, hint_string: '' }],
    };
    expect(setterlessProperties(rows, {})).toEqual({ ShapeCast2D: ['collision_result'] });
  });
});

describe('doublePropertiesFromApi', () => {
  const setter = (name, meta) => ({ name, arguments: [{ name: 'value', type: 'float', meta }] });
  const api = {
    classes: [
      { name: 'Object' },
      { name: 'Node', inherits: 'Object' },
      { name: 'Resource', inherits: 'Object' },
      {
        name: 'Timer',
        inherits: 'Node',
        properties: [
          { name: 'wait_time', setter: 'set_wait_time' },
          { name: 'scale', setter: 'set_scale' },
          { name: 'time_left' },
        ],
        methods: [setter('set_wait_time', 'double'), setter('set_scale', 'float')],
      },
      {
        name: 'Stream',
        inherits: 'Resource',
        properties: [{ name: 'bpm', setter: 'set_bpm' }],
        methods: [setter('set_bpm', 'double')],
      },
      {
        name: 'Engine',
        inherits: 'Object',
        properties: [{ name: 'time_scale', setter: 'set_time_scale' }],
        methods: [setter('set_time_scale', 'double')],
      },
    ],
  };

  it('lists the double setters of Node and Resource classes alone', () => {
    expect(doublePropertiesFromApi(api)).toEqual({ Timer: ['wait_time'], Stream: ['bpm'] });
  });
});

describe('intWidthsFromApi', () => {
  const apiOf = (type, meta) => ({
    classes: [
      { name: 'Node' },
      { name: 'Object' },
      ...['Node', 'Object'].map((inherits) => ({
        name: `${inherits}Child`,
        inherits,
        properties: [
          { name: 'slot', setter: 'set_slot' },
          { name: 'wait_time', setter: 'set_wait_time' },
          { name: 'read_only' },
        ],
        methods: [
          {
            name: 'set_slot',
            arguments: [
              { type: 'int', meta: 'int32' },
              { type, meta },
            ],
          },
          { name: 'set_wait_time', arguments: [{ type: 'float', meta: 'double' }] },
        ],
      })),
    ],
  });

  it.each([
    ['int', 'int64', 'int64'],
    ['int', 'uint32', 'uint32'],
    ['bitfield::MouseButtonMask', undefined, 'uint32'],
  ])('states the width of a setter that takes %s (%s) on a Node class', (type, meta, width) => {
    expect(intWidthsFromApi(apiOf(type, meta))).toEqual({ NodeChild: { slot: width } });
  });

  it.each([
    ['int', 'int32'],
    ['int', 'char32'],
    ['enum::Key', undefined],
  ])('leaves out a setter that takes %s (%s), which reads as int32', (type, meta) => {
    expect(intWidthsFromApi(apiOf(type, meta))).toEqual({});
  });

  it('throws on a width that no slot reader has', () => {
    expect(() => intWidthsFromApi(apiOf('int', 'uint16'))).toThrow('NodeChild.slot takes uint16');
  });
});

describe('releaseOf', () => {
  it('keeps the major, minor and patch numbers of a capture version', () => {
    expect(releaseOf('4.6.3.stable.fedora.7d41c59c4')).toBe('4.6.3');
  });
});

describe('deriveBaseTypes', () => {
  it('emits one entry per hop, not just the leaf', () => {
    const table = deriveBaseTypes([
      { name: 'HSlider', chain: ['Slider', 'Range', 'Control', 'CanvasItem', 'Node', 'Object'] },
    ]);
    expect(table).toEqual({
      HSlider: 'Slider',
      Slider: 'Range',
      Range: 'Control',
      Control: 'CanvasItem',
      CanvasItem: 'Node',
    });
  });

  it('stops at Node and never emits Object', () => {
    const table = deriveBaseTypes([{ name: 'Timer', chain: ['Node', 'Object'] }]);
    expect(table).toEqual({ Timer: 'Node' });
  });

  it('refuses a node whose chain is absent, rather than emitting no base for it', () => {
    // The silence the scaffold's catalog check cannot reach: the name is in the catalog, so every
    // spelling check passes, while the type lands in NODE_BASE_TYPES with no base and no validator.
    expect(() => deriveBaseTypes([{ name: 'Orphan' }])).toThrow(/Orphan has no chain/);
    expect(() => deriveBaseTypes([{ name: 'Orphan', chain: [] }])).toThrow(/Orphan has no chain/);
  });

  it('exempts Node, which has nowhere above it to go', () => {
    expect(deriveBaseTypes([{ name: 'Node', chain: ['Object'] }])).toEqual({});
  });

  it('refuses a table a base-walk could not leave', () => {
    // Two chains can agree on every hop and still close a loop. Every consumer bounds its own
    // walk, so the cycle hangs nothing but truncates an ancestry, the failure this table prevents.
    expect(() =>
      deriveBaseTypes([
        { name: 'X', chain: ['A', 'B'] },
        { name: 'Y', chain: ['B', 'A'] },
      ])
    ).toThrow(/has a cycle: walking up from/);
  });

  it('throws when two chains disagree about a class parent', () => {
    expect(() =>
      deriveBaseTypes([
        { name: 'A', chain: ['Mid', 'Node', 'Object'] },
        { name: 'C', chain: ['Mid', 'Other', 'Node', 'Object'] },
      ])
    ).toThrow(/Mid has two different bases/);
  });

  it('sorts keys so regenerating produces a stable diff', () => {
    const table = deriveBaseTypes([
      { name: 'Zebra', chain: ['Node', 'Object'] },
      { name: 'Alpha', chain: ['Node', 'Object'] },
    ]);
    expect(Object.keys(table)).toEqual(['Alpha', 'Zebra']);
  });

  it('the committed nodeBaseTypes.generated.ts matches the committed catalog', () => {
    expect(readFileSync(OUT, 'utf8')).toBe(renderFromCatalog());
  });

  it('the committed resourceBaseTypes.generated.ts matches the captured bases', () => {
    expect(readFileSync(RESOURCE_OUT, 'utf8')).toBe(renderFromResourceBases());
  });

  it('the committed classProperties.generated.ts matches the captures', () => {
    // The property rows ship to the editor for hover and completion, so a capture that
    // gains a property without a re-run would leave the host describing an older ClassDB.
    expect(readFileSync(PROPERTIES_OUT, 'utf8')).toBe(renderFromPropertyCaptures());
  });

  it('the committed resourceTypeExclusions.generated.ts matches the captures', () => {
    expect(readFileSync(EXCLUSIONS_OUT, 'utf8')).toBe(renderFromExclusionCaptures());
  });

  it('the committed typedCollectionProperties.generated.ts matches the captures', () => {
    expect(readFileSync(TYPED_COLLECTIONS_OUT, 'utf8')).toBe(renderFromTypedCollectionCaptures());
  });

  it('the committed nodeDefaults.generated.ts matches the captures', () => {
    expect(readFileSync(NODE_DEFAULTS_MODULE_OUT, 'utf8')).toBe(renderFromNodeDefaultCaptures());
  });

  it('the committed propertyMethods.generated.ts matches the captures', () => {
    expect(readFileSync(PROPERTY_METHODS_MODULE_OUT, 'utf8')).toBe(renderFromPropertyMethodCaptures());
  });

  it('the committed doubleProperties.generated.ts matches the captures', () => {
    expect(readFileSync(DOUBLE_PROPERTIES_MODULE_OUT, 'utf8')).toBe(renderFromDoublePropertyCaptures());
  });

  it('the committed intWidths.generated.ts matches the captures', () => {
    expect(readFileSync(INT_WIDTHS_MODULE_OUT, 'utf8')).toBe(renderFromIntWidthCaptures());
  });

  it('the committed variantProperties.generated.ts matches the captures', () => {
    expect(readFileSync(VARIANT_PROPERTIES_OUT, 'utf8')).toBe(renderFromVariantPropertyCaptures());
  });

  it('the committed classList.generated.ts matches the captures', () => {
    expect(readFileSync(CLASS_LIST_OUT, 'utf8')).toBe(renderFromClassList());
  });

  it('renders one row per captured property, so no class is dropped', () => {
    const total = [PROPS_OUT, RESOURCE_PROPS_OUT]
      .map((path) => JSON.parse(readFileSync(path, 'utf8')))
      .reduce((sum, table) => sum + Object.values(table).reduce((rows, list) => rows + list.length, 0), 0);
    expect(renderFromPropertyCaptures().match(/^\s*\["/gm)?.length).toBe(total);
  });

  it('the gallery hand-writes no resource chain the capture disagrees with', () => {
    // RESOURCE_CLASSES spells its ancestry by hand, so it is compared with the capture rather
    // than either being trusted.
    const bases = JSON.parse(readFileSync(RESOURCE_BASES_OUT, 'utf8'));
    // `seen` so a cyclic capture fails this assertion instead of hanging the run.
    const derived = (name) => {
      const chain = [];
      const seen = new Set([name]);
      for (let c = bases[name]; c !== undefined && !seen.has(c); c = bases[c]) {
        seen.add(c);
        chain.push(c);
      }
      return chain;
    };
    for (const { name, chain } of RESOURCE_CLASSES) {
      expect(chain, `${name}`).toEqual(derived(name));
    }
  });
});
