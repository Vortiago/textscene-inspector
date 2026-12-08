/**
 * One invariant over every resource slot a semantic rule branches on: `key = null` says exactly what omitting `key` says.
 * Both reach a `Ref<T>` setter as an invalid Ref (`variant_parser.cpp:699` reads `null` and `nil` to `Variant()`,
 * `variant.cpp:543` converts NIL to a null object), yet `'null'` is a truthy string that steps over a `!ref` guard.
 * Each row pins the literal diagnostics with severity, since two runs failing open alike still match each other.
 */

import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stripComments } from '@textscene/dev-kit';
import { lint, node, scene, subResource } from './testing/testkit.js';
import { allSourceFiles, srcRoot } from './testing/ruleNameScrape.js';
import '../linter/index.js';

interface Slot {
  /** The source file, relative to `src`, whose call site this row answers for. */
  site: string;
  /** The node type under test. */
  type: string;
  /** The resource-slot property whose two spellings must agree, or {@link EVERY_KEY} for a sweep over every key. */
  prop: string;
  /** The property a {@link EVERY_KEY} row sets, since such a sweep names no key of its own. */
  probe?: string;
  /** Other properties the rule is gated on (autoplay, a layer count, a sibling texture). */
  props?: Record<string, string | number | boolean>;
  /** A parent heading the node needs to be legal, and the node's `parent` path. */
  parent?: { block: string; path: string };
  /** Extra scene blocks, for example a sub-resource the accept case would reference. */
  extra?: string[];
  /**
   * `severity ruleName` per diagnostic, sorted: everything the empty slot owes,
   * and nothing else. `[]` states that silence is the answer.
   */
  expected: string[];
}

/** The key a call site stands for when it passes the value of every property a section holds. */
const EVERY_KEY = '*';

const staticBody3d = node('StaticBody3D', {}, { name: 'Body' });
const staticBody2d = node('StaticBody2D', {}, { name: 'Body' });

/** A decodable `tile_map_data`: the 2-byte format header plus one 12-byte cell record. */
const oneTile = 'PackedByteArray("AAAAAAAAAAAAAAAAAAA=")';

/** Attach one call site to the rows that answer for it. */
function at(site: string, rows: Omit<Slot, 'site'>[]): Slot[] {
  return rows.map((row) => ({ ...row, site }));
}

/**
 * Every slot the shared predicates are asked about anywhere in `src`, grouped by the call site that asks, so the
 * floor is derived, not declared. The expectations are measured from the rules, and the warnings among them are the
 * null-resource arm of that class's own `get_configuration_warnings()`.
 */
const SLOTS: Slot[] = [
  ...at('linter/physics/castLinterRule.ts', [
    { type: 'ShapeCast2D', prop: 'shape', expected: ['warning shapecast2d-missing-shape'] },
    { type: 'ShapeCast3D', prop: 'shape', expected: ['warning shapecast3d-missing-shape'] },
  ]),
  // The inverse defect: a cleared slot must not read as a dangling reference.
  ...at('linter/physics/collisionShapeLinterRule.ts', [
    {
      type: 'CollisionShape2D',
      prop: 'shape',
      parent: { block: staticBody2d, path: '.' },
      expected: ['warning collisionshape2d-requires-shape'],
    },
    {
      type: 'CollisionShape3D',
      prop: 'shape',
      parent: { block: staticBody3d, path: '.' },
      expected: ['warning collisionshape3d-requires-shape'],
    },
  ]),
  ...at('linter/excludedResourceTypes.ts', [
    { type: 'OmniLight3D', prop: EVERY_KEY, probe: 'light_projector', expected: [] },
  ]),
  ...at('linter/physics/navigationRegionLinterRule.ts', [
    {
      type: 'NavigationRegion2D',
      prop: 'navigation_polygon',
      expected: ['warning navigationregion2d-requires-navigation-polygon'],
    },
    {
      type: 'NavigationRegion3D',
      prop: 'navigation_mesh',
      expected: ['warning navigationregion3d-requires-navigation-mesh'],
    },
  ]),
  ...at('nodes/2d/animatedsprite2d/linter.ts', [
    {
      type: 'AnimatedSprite2D',
      prop: 'sprite_frames',
      expected: ['warning animatedsprite2d-requires-spriteframes'],
    },
    {
      // `set_animation` ERR_FAILs and clears the name when frames is null
      // (animated_sprite_2d.cpp), so the named animation is an error, not advice.
      type: 'AnimatedSprite2D',
      prop: 'sprite_frames',
      props: { animation: '&"walk"' },
      expected: [
        'error animatedsprite2d-animation-no-spriteframes',
        'warning animatedsprite2d-requires-spriteframes',
      ],
    },
  ]),
  ...at('nodes/2d/lightoccluder2d/linter.ts', [
    { type: 'LightOccluder2D', prop: 'occluder', expected: ['warning lightoccluder2d-requires-occluder'] },
  ]),
  ...at('nodes/2d/particles/gpuparticles2d/linter.ts', [
    {
      type: 'GPUParticles2D',
      prop: 'process_material',
      expected: ['warning gpuparticles2d-missing-process-material'],
    },
  ]),
  ...at('nodes/2d/path2d/linter.ts', [
    { type: 'Path2D', prop: 'curve', expected: ['info path2d-missing-curve'] },
    // The slot that excuses the warning above, so a cleared one must not excuse
    // it: the exemption is "a script assigns the curve at runtime", and
    // `script = null` carries no script to do that. Read raw, `'null'` is a
    // truthy string and silenced the warning it is listed here to preserve.
    { type: 'Path2D', prop: 'script', expected: ['info path2d-missing-curve'] },
  ]),
  ...at('nodes/2d/pointlight2d/linter.ts', [
    { type: 'PointLight2D', prop: 'texture', expected: ['warning pointlight2d-requires-texture'] },
  ]),
  ...at('nodes/2d/sprite2d/linter.ts', [
    { type: 'Sprite2D', prop: 'texture', expected: ['info sprite2d-requires-texture'] },
  ]),
  ...at('nodes/2d/tiles/tilemap/linter.ts', [
    {
      type: 'TileMap',
      prop: 'tile_set',
      props: { 'layer_0/tile_data': 'PackedInt32Array(0, 0, 0)' },
      expected: ['info tilemap-requires-tileset', 'warning tilemap-deprecated'],
    },
  ]),
  ...at('nodes/2d/tiles/tilemaplayer/linter.ts', [
    {
      type: 'TileMapLayer',
      prop: 'tile_set',
      props: { tile_map_data: oneTile },
      expected: ['info tilemaplayer-requires-tileset'],
    },
  ]),
  ...at('nodes/2d/ui/basebutton/linter.ts', [
    {
      // Silence is the whole answer, and it bites: `toggle_mode` defaults false on a
      // plain Button, so a predicate that read `null` as a group would warn here.
      type: 'Button',
      prop: 'button_group',
      expected: [],
    },
  ]),
  // The script slot, where the engine's own test is `get_script().is_null()`
  // (container.cpp:210): true for a cleared slot, so the warning is owed for
  // both spellings and not only for the absent key.
  ...at('nodes/2d/ui/container/linter.ts', [
    { type: 'Container', prop: 'script', expected: ['warning container-no-script'] },
  ]),
  ...at('nodes/3d/animatedsprite3d/linter.ts', [
    {
      type: 'AnimatedSprite3D',
      prop: 'sprite_frames',
      expected: ['warning animatedsprite3d-requires-spriteframes'],
    },
    {
      type: 'AnimatedSprite3D',
      prop: 'sprite_frames',
      props: { animation: '&"walk"' },
      expected: [
        'error animatedsprite3d-animation-no-spriteframes',
        'warning animatedsprite3d-requires-spriteframes',
      ],
    },
  ]),
  ...at('nodes/3d/csg/linter.ts', [
    { type: 'CSGMesh3D', prop: 'mesh', expected: ['info csgmesh3d-requires-mesh'] },
  ]),
  // One texture slot per Decal row: each is separately capable of standing in for
  // "has a texture", so each has to be seen as empty on its own.
  ...at('nodes/3d/decal/linter.ts', [
    { type: 'Decal', prop: 'texture_albedo', expected: ['warning decal-requires-texture'] },
    { type: 'Decal', prop: 'texture_normal', expected: ['warning decal-requires-texture'] },
    { type: 'Decal', prop: 'texture_orm', expected: ['warning decal-requires-texture'] },
    { type: 'Decal', prop: 'texture_emission', expected: ['warning decal-requires-texture'] },
  ]),
  ...at('nodes/3d/gridmap/linter.ts', [
    { type: 'GridMap', prop: 'mesh_library', expected: ['info gridmap-requires-mesh-library'] },
  ]),
  ...at('nodes/3d/occluderinstance3d/linter.ts', [
    {
      type: 'OccluderInstance3D',
      prop: 'occluder',
      expected: ['warning occluderinstance3d-missing-occluder'],
    },
  ]),
  ...at('nodes/3d/particles/cpuparticles3d/linter.ts', [
    { type: 'CPUParticles3D', prop: 'mesh', expected: ['warning cpuparticles3d-requires-mesh'] },
  ]),
  // Every draw pass, not just the first: an empty pass is what Godot writes for an
  // index below the count, so each index has to read as empty rather than dangling.
  ...at('nodes/3d/particles/gpuparticles3d/linter.ts', [
    ...['process_material', 'draw_pass_1', 'draw_pass_2', 'draw_pass_3', 'draw_pass_4'].map((prop) => ({
      type: 'GPUParticles3D',
      prop,
      expected: [
        'warning gpuparticles3d-missing-process-material',
        'warning gpuparticles3d-no-draw-pass-mesh',
      ],
    })),
  ]),
  ...at('nodes/3d/sprite3d/linter.ts', [
    { type: 'Sprite3D', prop: 'texture', expected: ['info sprite3d-requires-texture'] },
  ]),
  ...at('nodes/3d/voxelgi/linter.ts', [
    { type: 'VoxelGI', prop: 'data', expected: ['warning voxelgi-missing-data'] },
  ]),
  // Both slots answer with the same warning: it is a conjunction over the two
  // (world_environment.cpp:187), so clearing either one leaves both empty here.
  ...at('nodes/3d/worldenvironment/linter.ts', [
    {
      type: 'WorldEnvironment',
      prop: 'environment',
      expected: ['warning worldenvironment-requires-environment'],
    },
    {
      type: 'WorldEnvironment',
      prop: 'camera_attributes',
      expected: ['warning worldenvironment-requires-environment'],
    },
    // The third first-wins group. It is NOT in the "neither resource" guard
    // (world_environment.cpp:187 names only the other two), so a compositor-only
    // node still carries that warning whether the slot is held or cleared.
    {
      type: 'WorldEnvironment',
      prop: 'compositor',
      expected: ['warning worldenvironment-requires-environment'],
    },
    // A viewport's `world_3d` decides which first-wins group a WorldEnvironment under it joins.
    // A cleared one passes the parent's world through (viewport.cpp:4674-4677), as an absent one does.
    { type: 'SubViewport', prop: 'world_3d', expected: [] },
  ]),
  ...at('nodes/animation/animationtree/linter.ts', [
    { type: 'AnimationTree', prop: 'tree_root', expected: ['warning animationtree-missing-tree-root'] },
  ]),
  ...at('nodes/audio/audiostreamplayer/linter.ts', [
    {
      type: 'AudioStreamPlayer',
      prop: 'stream',
      props: { autoplay: true },
      expected: ['info audiostreamplayer-autoplay-without-stream'],
    },
  ]),
  ...at('nodes/audio/audiostreamplayer2d/linter.ts', [
    {
      type: 'AudioStreamPlayer2D',
      prop: 'stream',
      props: { autoplay: true },
      expected: ['info audiostreamplayer2d-autoplay-without-stream'],
    },
  ]),
  ...at('nodes/paths/path3d/linter.ts', [
    { type: 'Path3D', prop: 'curve', expected: ['info path3d-requires-curve'] },
  ]),
  ...at('nodes/physics/3d/softbody3d/linter.ts', [
    { type: 'SoftBody3D', prop: 'mesh', expected: ['warning valid-softbody3d-mesh'] },
  ]),
];

/** The scene for one slot, with the property absent or explicitly cleared. */
function sceneFor(slot: Slot, value: 'absent' | 'null' | 'nil'): string {
  const props = { ...(slot.props ?? {}) };
  if (value !== 'absent') props[slot.probe ?? slot.prop] = value;
  const heading = node(slot.type, props, slot.parent ? { parent: slot.parent.path } : {});
  const blocks = [...(slot.extra ?? [])];
  if (slot.parent) blocks.push(slot.parent.block);
  blocks.push(heading);
  return scene(...blocks);
}

/** Rule name + severity per diagnostic, sorted: the comparable shape of a lint result. */
function shapeOf(content: string): string[] {
  return lint(content)
    .map((d) => `${d.severity} ${d.ruleName}`)
    .sort();
}

/** Where the predicates live: their own calls are the definition, not a slot. */
const PREDICATE_MODULES = ['linter/resourceChecker.ts', 'godot/scene/resourceLiteral.ts'];

/**
 * Every function the modules export over a raw slot value, which is a parameter named `resourceRef`. Derived, not
 * listed: a hand-written roster misses the predicate it forgets, and a new one is swept the day it is written.
 */
function slotPredicates(): string[] {
  return PREDICATE_MODULES.flatMap((module) => {
    const source = stripComments(readFileSync(join(srcRoot, module), 'utf8'));
    return [...source.matchAll(/\bexport function (\w+)\s*\(([^)]*)\)/g)]
      .filter(([, , params]) => /\bresourceRef\b/.test(params!))
      .map(([, name]) => name!);
  }).sort();
}

const PREDICATES = slotPredicates().join('|');
const HELPER_CALL_RE = new RegExp(`\\b(?:${PREDICATES})\\(([^()]*)\\)`, 'g');
/** The same calls counted without their argument, so one the pair above cannot bracket is still seen. */
const HELPER_OPENER_RE = new RegExp(`\\b(?:${PREDICATES})\\(`, 'g');
const DOT_KEY_RE = /\.([A-Za-z_$][\w$]*)\s*$/;
const QUOTED_KEY_RE = /\[\s*['"]([^'"]+)['"]\s*\]\s*$/;
const COMPUTED_KEY_RE = /\[\s*([A-Za-z_$][\w$]*)\s*\]\s*$/;
/** A local passed as the slot argument, alone or after the scene: `script` or `scene, script`. */
const BARE_LOCAL_RE = /(?:^|,)\s*([A-Za-z_$][\w$]*)\s*$/;
/** An initialiser that is one predicate call, such as `heldResource(rawProps.script)`: its argument names the slot. */
const WRAPPED_READ_RE = new RegExp(`^\\s*(?:${PREDICATES})\\(([^()]*)\\)\\s*$`);
/** A `.tscn` property key, which is how a resolved literal is told from a stray one. */
const PROPERTY_KEY_RE = /^[a-z][a-z0-9_]*$/;

/**
 * Every non-test linter source under `src`, relative to it: a file under `linter/`, or one a slice names for the
 * linter. The shared walk, not a local one: it carries the anti-vacuity floor. A renderer parser asks the same
 * predicates, and its own tests answer for its slots, as no rule branches on them.
 */
function sourceFiles(): string[] {
  return allSourceFiles()
    .map((f) => relative(srcRoot, f))
    .filter((file) => file.startsWith('linter/') || /linter[^/]*\.ts$/i.test(file));
}

/** The `.tscn` property keys among an expression's string literals, ascending. */
function keyLiterals(expression: string): string[] {
  return [...expression.matchAll(/['"]([^'"]*)['"]/g)]
    .map((m) => m[1]!)
    .filter((key) => PROPERTY_KEY_RE.test(key))
    .sort();
}

/**
 * The property keys a predicate's argument names: a property read (`rawProps.shape`,
 * `rawProps['shape']`), a computed key, or a local bound to either.
 */
function keysOf(source: string, argument: string, hops = 0): string[] {
  const literal = DOT_KEY_RE.exec(argument) ?? QUOTED_KEY_RE.exec(argument);
  if (literal) return [literal[1]!];
  const identifier = (COMPUTED_KEY_RE.exec(argument) ?? BARE_LOCAL_RE.exec(argument))?.[1];
  return identifier ? keysBehind(source, identifier, hops) : [];
}

/** Whether `identifier` is the value half of a `for (const [key, value] of Object.entries(…))` loop. */
function isBoundToEveryValue(source: string, identifier: string): boolean {
  return new RegExp(
    `\\bfor\\s*\\(\\s*const\\s+\\[\\s*\\w+\\s*,\\s*${identifier}\\s*\\]\\s+of\\s+Object\\.entries\\(`
  ).test(source);
}

/**
 * The property keys a source-level identifier stands for.
 *
 * Follows the binding back to the literals: a `const` whose initialiser holds them
 * (an array of keys, or a ternary between two), one predicate call over a property
 * read, or a name bound over such a const by a `for`-`of` or an array callback, one
 * derivation at a time. A value bound by a loop over `Object.entries` stands for every key.
 */
function keysBehind(source: string, identifier: string, hops = 0): string[] {
  if (hops > 3) return [];
  const initialiser = new RegExp(`\\bconst\\s+${identifier}\\s*=\\s*([^;]+);`).exec(source)?.[1];
  if (initialiser !== undefined) {
    const literals = keyLiterals(initialiser);
    if (literals.length > 0) return literals;
    const wrapped = WRAPPED_READ_RE.exec(initialiser)?.[1];
    if (wrapped !== undefined) return keysOf(source, wrapped.trim(), hops + 1);
    // Derived from another list, for example `KEYS.filter(...)`: follow the receiver.
    const receiver = /^\s*(\w+)\s*\./.exec(initialiser)?.[1];
    return receiver ? keysBehind(source, receiver, hops + 1) : [];
  }
  if (isBoundToEveryValue(source, identifier)) return [EVERY_KEY];
  const boundOver =
    new RegExp(`\\bfor\\s*\\(\\s*const\\s+${identifier}\\s+of\\s+(\\w+)`).exec(source)?.[1] ??
    new RegExp(`(\\w+)\\.\\w+\\(\\s*\\(?\\s*${identifier}\\s*\\)?\\s*=>`).exec(source)?.[1];
  return boundOver ? keysBehind(source, boundOver, hops + 1) : [];
}

/** Written only by withGodotImports, never cleared: a godot module is read once per run. */
const godotSourceByPath = new Map<string, string>();

function readGodotSource(path: string): string {
  const cached = godotSourceByPath.get(path);
  if (cached !== undefined) return cached;
  const source = readFileSync(path, 'utf8');
  godotSourceByPath.set(path, source);
  return source;
}

/** `source` and every godot/ module it imports, so a key list declared there reads as one declared here. */
function withGodotImports(file: string, source: string): string {
  const specifiers = [...source.matchAll(/from\s+'(\.[^']*\/godot\/[^']+)'/g)].map((m) => m[1]!);
  const imported = specifiers.map((specifier) =>
    readGodotSource(join(srcRoot, dirname(file), `${specifier.replace(/\.js$/, '')}.ts`))
  );
  return [source, ...imported].join('\n');
}

/**
 * Every `<file> <prop>` the shared predicates are asked about, plus the call sites
 * whose argument could not be read back to a property key. An unreadable site is a
 * failure and not a skip: a slot that hides from this scan is exactly the slot that
 * would go un-answered below.
 */
function sweptSlots(): { slots: string[]; unreadable: string[] } {
  const slots = new Set<string>();
  const unreadable: string[] = [];
  for (const file of sourceFiles()) {
    if (PREDICATE_MODULES.includes(file)) continue;
    const source = readFileSync(join(srcRoot, file), 'utf8');
    const calls = [...source.matchAll(HELPER_CALL_RE)];
    const declarations = calls.length > 0 ? withGodotImports(file, source) : source;
    let bracketed = 0;
    for (const [call, rawArg] of calls) {
      bracketed++;
      const keys = keysOf(declarations, rawArg!.trim());
      if (keys.length === 0) unreadable.push(`${file}: ${call}`);
      for (const key of keys) slots.add(`${file} ${key}`);
    }
    // Counted separately because a call whose argument nests parentheses does not
    // match the pair above at all: it would be skipped in silence rather than
    // reported unreadable, which is the one way past this floor.
    const opened = [...source.matchAll(HELPER_OPENER_RE)].length;
    if (opened !== bracketed) {
      unreadable.push(`${file}: ${opened - bracketed} call(s) whose argument this scan cannot bracket`);
    }
  }
  return { slots: [...slots].sort(), unreadable };
}

describe('an explicitly cleared resource slot reads as an empty one', () => {
  it.each(SLOTS.map((s) => [`${s.type}.${s.prop}`, s] as const))(
    '%s = null says what omitting it says, and both say what the rule owes',
    (_label, slot) => {
      expect(shapeOf(sceneFor(slot, 'null'))).toEqual(slot.expected);
      expect(shapeOf(sceneFor(slot, 'absent'))).toEqual(slot.expected);
      // `nil` is the same arm of the same `if` (`variant_parser.cpp:699`), so it
      // owes the same answer. Godot's writer never emits it, which bounds how
      // often it is seen and not whether the loader takes it.
      expect(shapeOf(sceneFor(slot, 'nil'))).toEqual(slot.expected);
    }
  );

  // One scan for both assertions: it reads every source file in the package.
  const swept = sweptSlots();

  it('derives the predicates from the modules, so the one a roster would forget is swept too', () => {
    expect(slotPredicates()).toEqual(
      expect.arrayContaining([
        'checkResourceExists',
        'heldResource',
        'resolveResourceSlot',
        'resourceSlotIsEmpty',
      ])
    );
  });

  it('follows a local back through the predicate call that bound it', () => {
    const source =
      'const script = heldResource(rawProps.script);\nif (!checkResourceExists(scene, script)) {}';
    expect(keysOf(source, 'scene, script')).toEqual(['script']);
  });

  it('reads a value bound by a loop over Object.entries as every key', () => {
    const source = 'for (const [key, value] of Object.entries(rawProps)) resolveResourceSlot(scene, value);';
    expect(keysOf(source, 'scene, value')).toEqual([EVERY_KEY]);
  });

  it('answers for every slot the shared predicates are asked about', () => {
    const rows = [...new Set(SLOTS.map((s) => `${s.site} ${s.prop}`))].sort();
    expect(swept.slots).toEqual(rows);
  });

  it('reads every call site, so none can hide behind an argument this scan cannot follow', () => {
    expect(swept.unreadable).toEqual([]);
  });

  it('still reports a slot that names a resource nothing declares', () => {
    // A dangling id is still an error, and only the deliberate `null` is exempt:
    // `danglingResources.ts` must not read a cleared slot as a dangling reference.
    const dangling = scene(
      staticBody3d,
      node('CollisionShape3D', { shape: 'SubResource("nope_1")' }, { parent: '.' })
    );
    expect(shapeOf(dangling).some((s) => s.startsWith('error '))).toBe(true);
  });

  it('still resolves a slot that names a declared resource', () => {
    const resolved = scene(
      subResource('BoxShape3D', {}, 'shape_1'),
      staticBody3d,
      node('CollisionShape3D', { shape: 'SubResource("shape_1")' }, { parent: '.' })
    );
    expect(shapeOf(resolved)).toEqual([]);
  });
});
