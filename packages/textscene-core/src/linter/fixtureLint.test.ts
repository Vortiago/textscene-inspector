/**
 * Lint guard over `scenes/fixtures` and every folder under it. A positive fixture produces no error. A negative
 * `edge-*` fixture in INTEGRATION_FIXTURES_WITH_ERRORS produces at least one, so its rule still fires. A fixture under
 * a `project.godot` is linted with that project's files. The caller chooses other directories (`pnpm lint:scenes`).
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { Linter } from './Linter.js';
import { parseHeading } from '../parser/utils.js';
import { createDiskResRoots } from '../resources/diskProject.js';
import { isWithinRoot, pathCaseOf } from '../resources/resPath.js';
import type { ResourceProvider } from '../resources/ResourceProvider.js';
import { rootDirOf } from '../resources/testing/rootDirOf.js';
import { isUndeclaredRuleName } from './testing/ruleNames.js';
import type { Diagnostic } from './types.js';
import './index.js';
import { errorsOf } from './testing/tierLists';
import { fixturesDir, sceneFiles } from '../parser/testing/parserKit.js';
import { isGodotTextResourcePath } from '../godot/project/resourceFormats.js';

const CAMERA_2D_ENTER_ORDER =
  'several enabled cameras are the point: the first to enter claims the viewport (camera_2d.cpp:353-355), and a call or a write of enabled moves it';

/**
 * Fixtures allowed an advisory (warning or info), keyed by the exact rules they may trip and asserted as set equality.
 * Only `edge-*` fixtures are exempt, by pattern. A fixture shows one thing configured correctly, so an advisory usually
 * means the fixture is wrong.
 * Keyed by rule, not filename, so the exemption does not blind a fixture to every later rule. Add an entry only when
 * the advisory is the fixture's point: fixing the fixture is the default.
 */
const FIXTURE_ADVISORIES: Readonly<Record<string, { rules: readonly string[]; reason: string }>> = {
  'integration-trail-foreign-owner-in-content.tscn': {
    rules: ['unresolved-parent-path'],
    reason:
      'the heading names a parent="Missing" that walks nowhere on purpose: Godot falls back to the parent_id_path trail (packed_scene.cpp:161-163), and the linter cannot open the instanced scene to follow it',
  },
  'integration-trail-name-in-content.tscn': {
    rules: ['unresolved-parent-path'],
    reason:
      'the heading names a parent="Missing" that walks nowhere on purpose: Godot falls back to the parent_id_path trail (packed_scene.cpp:161-163), and the linter cannot open the instanced scene to follow it',
  },
  'integration-trail-parent-in-content.tscn': {
    rules: ['unresolved-parent-path'],
    reason:
      'the heading names a parent="Missing" that walks nowhere on purpose: Godot falls back to the parent_id_path trail (packed_scene.cpp:161-163), and the linter cannot open the instanced scene to follow it',
  },
  'in-game/unit-in-game-camera3d.tscn': {
    rules: ['camera3d-multiple-current'],
    reason:
      'two current cameras are the point: each claims the viewport in tree order and the last claim wins (viewport.cpp:4565-4581), which the In-game golden shows',
  },
  'in-game/unit-in-game-call-camera2d.tscn': {
    rules: ['camera2d-multiple-enabled'],
    reason: CAMERA_2D_ENTER_ORDER,
  },
  'in-game/unit-in-game-call-camera2d-nested.tscn': {
    rules: ['camera2d-multiple-enabled'],
    reason: CAMERA_2D_ENTER_ORDER,
  },
  'in-game/unit-in-game-call-camera2d-properties.tscn': {
    rules: ['camera2d-multiple-enabled'],
    reason: CAMERA_2D_ENTER_ORDER,
  },
  'in-game/unit-in-game-call-start-2d.tscn': {
    rules: ['camera2d-multiple-enabled'],
    reason: CAMERA_2D_ENTER_ORDER,
  },
  'in-game/unit-in-game-call-start-current.tscn': {
    rules: ['camera3d-multiple-current'],
    reason:
      'three current cameras are the point: each claims the viewport as it enters and the last claim wins (camera_3d.cpp:189-191)',
  },
  'shader-globals/unit-shader-globals.tscn': {
    rules: ['shaderglobalsoverride-multiple-in-scene'],
    reason:
      'two override nodes are the point: only the first in tree order is active (shader_globals_override.cpp:226-246), which the golden shows',
  },
  'unit-gpuparticles3d-shader.tscn': {
    rules: ['gpuparticles3d-missing-process-material'],
    reason:
      "the Default emitter has no process material so that Godot's default particles shader runs, and the editor warns about it (gpu_particles_3d.cpp:366-367)",
  },
  'unit-collision-shapes-2d.tscn': {
    rules: ['collisionshape2d-polygon-shape-limited-editing'],
    reason:
      'the convex and concave polygon shapes are in the fixture so their drawing shows, and the editor warns about both classes (collision_shape_2d.cpp:184-189)',
  },
  'unit-collision-shapes-2d-lit.tscn': {
    rules: ['collisionshape2d-polygon-shape-limited-editing'],
    reason: 'the shapes of unit-collision-shapes-2d.tscn, under 2D lights',
  },
  'integration-unsupported-hierarchy.tscn': {
    rules: ['collisionshape3d-invalid-parent', 'collisionobject3d-needs-collision-shape'],
    reason:
      'the hierarchy Godot allows but does not treat as collision geometry IS the fixture: a shape under a mesh, and bodies with no shape',
  },
  'unit-bone2d-gizmo-child.tscn': {
    rules: ['bone2d-invalid-parent', 'bone2d-chain-does-not-terminate'],
    reason:
      'the sub-scene whose Bone2D root joins no Skeleton2D on its own; the kite of the bone that instances it reaches this root',
  },
  'unit-clip-children-gpu-particles-2d.tscn': {
    rules: ['gpuparticles2d-missing-process-material'],
    reason:
      'the owner must draw no particle while its command keeps the group, and the editor warns about the missing material (gpu_particles_2d.cpp:376-377)',
  },
  'unit-pathfollow2d-parent.tscn': {
    rules: ['pathfollow2d-invalid-parent'],
    reason: 'the follower beneath a plain Node2D keeps its authored position, which the golden compares',
  },
  'unit-clip-children-nested-inert.tscn': {
    rules: ['canvasitem-ancestor-clips-children'],
    reason:
      'the inner owner clips under a clipping ancestor on purpose: Godot warns and still groups it, and the nested draw order is the fixture',
  },
  'unit-clip-children-nested-behind-order.tscn': {
    rules: ['canvasitem-ancestor-clips-children'],
    reason:
      'the inner owner clips under a clipping ancestor on purpose: the behind child of a nested inert owner draws first, and that order is the fixture',
  },
  'unit-clip-children-behind-owner.tscn': {
    rules: ['canvasitem-ancestor-clips-children'],
    reason:
      'the behind child clips under a clipping ancestor on purpose: Godot warns and still groups it, and its draw order before the sibling is the fixture',
  },
  'unit-clip-children-nested-boundary.tscn': {
    rules: ['canvasitem-ancestor-clips-children'],
    reason:
      'the group and the inner owner clip under a clipping ancestor on purpose: Godot warns and still groups them, and the order across the group is the fixture',
  },
  'unit-clip-children-behind-groups.tscn': {
    rules: ['canvasitem-ancestor-clips-children'],
    reason:
      'both groups clip under a clipping ancestor on purpose: Godot warns and still groups them, and what each copies is the fixture',
  },
  'unit-legacy-format.tscn': {
    rules: ['legacy-format-version'],
    reason:
      'a Godot 3 file; the single advisory IS the fixture, and the errors its pre-4.0 spellings would otherwise draw are what the suppression exists to withhold',
  },
  'unit-remote-transform-3d-cycle.tscn': {
    rules: ['remotetransform3d-relay-cycle'],
    reason:
      'the ring of relays IS the fixture, held so the pose of the harness frame can be measured against Godot',
  },
  'unit-unsupported-nodes.tscn': {
    rules: ['collisionobject3d-needs-collision-shape'],
    reason: 'exists to show unsupported types; the Area3D has no shape on purpose',
  },
  'unit-canvas-group-nested.tscn': {
    rules: ['canvasgroup-nested-in-canvasgroup'],
    reason: 'the nested group is the fixture, held so the plain rect Godot draws for it can be measured',
  },
  'unit-cpuparticles2d-crossed-range.tscn': {
    rules: ['cpuparticles2d-param-min-above-max'],
    reason: 'the crossed velocity pair is the fixture, held so the range Godot loads can be measured',
  },
  'unit-label-autowrap-in-container.tscn': {
    rules: ['label-autowrap-needs-custom-minimum-size'],
    reason:
      'the fixture IS that shape: an autowrapped Label sized by its container with no custom_minimum_size, held so the height it reports can be measured against Godot',
  },
  'unit-label3d-text-direction.tscn': {
    rules: ['format:text_direction'],
    reason:
      'the row named Three sets text_direction to 3, which label_3d.cpp:705 takes and the hint does not list; the fixture measures that Godot shapes it as AUTO',
  },
  'unit-button-fill-rtl-text.tscn': {
    rules: ['format:alignment'],
    reason:
      'the setter accepts FILL at 3 (button.cpp:737-741), and the inspector hint lists 0–2 (button.cpp:814)',
  },
  'unit-instance-child.tscn': {
    rules: ['collisionobject3d-needs-collision-shape'],
    reason:
      "the Area3D root is a coin pickup whose shape comes from the scene that instances it; the fixture is about the instanced child's transform",
  },
  'unit-csg-combiner.tscn': {
    rules: ['collisionobject3d-needs-collision-shape'],
    reason:
      'the StaticBody3D holds CSG geometry rather than a CollisionShape3D; the fixture is about CSG boolean output, not collision',
  },
  'unit-world-environment-none.tscn': {
    rules: ['worldenvironment-requires-environment'],
    reason: 'the WorldEnvironment names no Environment on purpose, to pin the root Godot draws with none',
  },
  'unit-sprite-2d-shared-world-first-environment.tscn': {
    rules: ['single-worldenvironment'],
    reason:
      'the two WorldEnvironment nodes are the fixture, to pin that the first in tree order wins the shared world',
  },
  'unit-sprite2d-untextured.tscn': {
    rules: ['sprite2d-requires-texture'],
    reason: 'the two textureless Sprite2D nodes are the fixture, to pin that Godot draws nothing for them',
  },
  'unit-animatedsprite2d-untextured.tscn': {
    rules: ['animatedsprite2d-requires-spriteframes'],
    reason:
      'the two AnimatedSprite2D nodes without sprite_frames are the fixture, to pin that Godot draws nothing for them',
  },
  'unit-pointlight2d-untextured.tscn': {
    rules: ['pointlight2d-requires-texture'],
    reason:
      'the two PointLight2D nodes without a texture are the fixture, to pin that Godot lights nothing for them',
  },
  'unit-sprite3d-untextured.tscn': {
    rules: ['sprite3d-requires-texture'],
    reason:
      'the two Sprite3D nodes without a texture are the fixture, to pin that Godot draws nothing for them',
  },
  'unit-csg-mesh.tscn': {
    rules: ['csgmesh3d-requires-mesh'],
    reason:
      'the NoMesh node is deliberately meshless, to pin that Godot renders nothing rather than crashing or showing a placeholder',
  },
  'unit-csg-mesh-open-brush.tscn': {
    rules: ['resource-type-excluded-by-hint'],
    reason:
      'the QuadMesh on OpenQuad is the class the hint excludes, which is the advisory; the fixture measures that Godot draws nothing for it',
  },
  'unit-area-light-atlas-texture.tscn': {
    rules: ['resource-type-excluded-by-hint'],
    reason:
      'named for it: the AtlasTexture on area_texture is the class the hint excludes, which is the advisory',
  },
  'unit-pointlight2d-animated-texture-paused.tscn': {
    rules: ['resource-type-excluded-by-hint'],
    reason: 'the PointLight2D accepts the AnimatedTexture RID and displays its atlas copy',
  },
  'unit-pointlight2d-animated-texture-oneshot.tscn': {
    rules: ['resource-type-excluded-by-hint'],
    reason: 'the PointLight2D accepts the AnimatedTexture RID and displays its atlas copy',
  },
  'unit-material-animated-texture.tscn': {
    rules: ['resource-type-excluded-by-hint'],
    reason: 'the Decal accepts the AnimatedTexture RID and displays its atlas copy',
  },
  'unit-decal-atlas-texture.tscn': {
    rules: ['resource-type-excluded-by-hint'],
    reason:
      'the AtlasTexture and CanvasTexture on texture_albedo are the classes the hint excludes; the fixture measures what Godot draws for them',
  },
  'unit-animation-tree-stateless.tscn': {
    rules: ['animationtree-inactive'],
    reason: 'named for it: the tree is inactive on purpose, which is the advisory',
  },
  'unit-container.tscn': {
    rules: ['container-no-script'],
    reason:
      'demonstrates the bare Container type itself — no script attached is exactly what container.cpp:210-211 warns about, and this fixture exists to show that a plain, unscripted Container renders as nothing',
  },
  'unit-graph-edit.tscn': {
    rules: ['graphedit-scroll-offset-discarded'],
    reason:
      "exercises every ADD_PROPERTY GraphEdit binds, scroll_offset included, and in the saver's key order scroll_offset precedes zoom, so the load clamps it against an inverted range no authored value survives",
  },
  'unit-graph-edit-scroll-offset-clamped.tscn': {
    rules: ['graphedit-scroll-offset-discarded'],
    reason:
      'named for it: the fixture exists to move scroll_offset onto the clamp branch the advisory reports',
  },
  'unit-label-font-variation-bundled-embolden-high.tscn': {
    rules: ['format:variation_embolden'],
    reason:
      'named for it: 3.0 and 4.0 sit past the hint\'s "-2,2,0.01" (ClassDB 4.6.3: FontVariation.variation_embolden), which the advisory reports; the fixture measures that Godot loads and draws them',
  },
  'unit-progress-bar-embolden-fill.tscn': {
    rules: ['format:variation_embolden'],
    reason:
      'the 3.0 fill sits past the hint\'s "-2,2,0.01" (ClassDB 4.6.3: FontVariation.variation_embolden), which the advisory reports; the golden pins what Godot draws for it',
  },
  'unit-bool-numeric-slots.tscn': {
    rules: ['format:frame', 'format:z_index', 'format:rotation'],
    reason:
      'the fixture writes `true` into INT and FLOAT slots on purpose: the converted-spelling warning is the point, and the golden pins what Godot draws for it',
  },
  'unit-window-content-scale-unknown.tscn': {
    rules: ['format:content_scale_mode'],
    reason:
      'mode 3 is outside the enum on purpose: the warning is the point, and the golden pins the empty target Godot draws for it',
  },
  'unit-lightmap-gi-shadowmask-only.tscn': {
    rules: ['format:shadowmask_mode'],
    reason:
      'mode Only (3) is declared by the enum but absent from the inspector hint, so a script stores it: the fixture pins what Godot draws for it',
  },
  'unit-node-parent-id-path.tscn': {
    rules: ['unresolved-parent-path'],
    reason:
      'the node hangs off a path that names nothing on purpose: the warning is the point, and the golden pins where its parent_id_path seats it',
  },
  'unit-orphan-reroot.tscn': {
    rules: ['unresolved-parent-path'],
    reason:
      'each node hangs off a path that names nothing on purpose: the warning is the point, and the golden pins where Godot draws the re-rooted node',
  },
  'unit-pointlight2d-cookie-edge.tscn': {
    rules: ['format:energy'],
    reason:
      'the NegativeMix light has energy -2 on purpose: a negative energy shows the cookie edge as a darkened ring, and the golden pins what Godot draws for it',
  },
  'unit-tile-map.tscn': {
    rules: ['tilemap-deprecated'],
    reason:
      'TileMap itself is unconditionally deprecated (tile_map.cpp:843); the fixture demonstrates the legacy type, not a defect',
  },
};

const fixtures = fixturesDir();

/**
 * Fixtures that must produce an error, from the one file that lists them: files Godot refuses to load, which the
 * app-shell and extension suites open as a user would (`docs/user-flows.md` WEB-10 walks through the parse-error banner).
 * `lint-staged.config.mjs` reads the same JSON to skip them in the pre-commit hook, so "must error" and "do not lint"
 * agree. A linter red test does not belong here: assert the validator or the rule directly.
 */
const INTEGRATION_FIXTURES_WITH_ERRORS: ReadonlySet<string> = new Set(
  (
    JSON.parse(readFileSync(join(fixtures, 'negative-fixtures.json'), 'utf8')) as {
      files: string[];
    }
  ).files
);

/** An `edge-*` fixture is malformed or odd on purpose, so any advisory it draws is the fixture's point. */
function isEdgeFixture(name: string): boolean {
  return basename(name).startsWith('edge-');
}

/** The fixtures' roots: a fixture is linted in the nearest `project.godot` above it, and a flat one in none. */
const fixtureRoots = createDiskResRoots(null);

/** One fixture: where it lies, its name relative to `scenes/fixtures`, and the project it is linted in. */
interface Fixture {
  readonly path: string;
  readonly name: string;
  readonly provider: ResourceProvider | null;
}

/** The fixture's project, or null for a flat one. A project above `scenes/fixtures` is no fixture's own. */
async function projectOf(path: string): Promise<ResourceProvider | null> {
  const rootDir = await rootDirOf(fixtureRoots, path);
  return rootDir !== null && isWithinRoot(fixtures, rootDir, pathCaseOf(process.platform))
    ? fixtureRoots.rootOf(path)
    : null;
}

async function fixture(path: string): Promise<Fixture> {
  return { path, name: relative(fixtures, path), provider: await projectOf(path) };
}

function lintFixture({ path, provider }: Fixture): Promise<Diagnostic[]> {
  return new Linter().lintComplete(readFileSync(path, 'utf8'), provider);
}

/** Diagnostics for every fixture, keyed by its name. Written once, in `beforeAll`, before the checks read them. */
let diagnosticsByName = new Map<string, Diagnostic[]>();

/** A name no fixture has reads as clean, so a stale allowlist entry reports as one that no longer fires. */
function diagnosticsFor(name: string): Diagnostic[] {
  return diagnosticsByName.get(name) ?? [];
}

function lintFile(name: string): { errors: number; messages: string[] } {
  const errors = errorsOf(diagnosticsFor(name));
  return { errors: errors.length, messages: errors.map((e) => `${name}: ${e.message}`) };
}

/** Distinct advisory (warning or info) rule names one file trips. */
function advisoryRulesFor(name: string): string[] {
  return [
    ...new Set(
      diagnosticsFor(name)
        .filter((d) => d.severity !== 'error')
        .map((d) => d.ruleName)
    ),
  ];
}

describe('shipped scenes lint clean (bulk fixture guard)', () => {
  let all: Fixture[] = [];

  beforeAll(async () => {
    all = await Promise.all(sceneFiles(fixtures, isGodotTextResourcePath).map(fixture));
    diagnosticsByName = new Map(
      await Promise.all(all.map(async (linted) => [linted.name, await lintFixture(linted)] as const))
    );
  });

  it('finds the fixtures directory and its sub-projects (path layout guard)', () => {
    expect(all.length).toBeGreaterThan(0);
    expect(all.some((linted) => linted.provider !== null)).toBe(true);
  });

  it('every fixture but the edge-* ones reports an advisory only where allowlisted, rule by rule', () => {
    const unexpected: string[] = [];
    for (const { name } of all) {
      if (isEdgeFixture(name)) continue;
      const allowed = new Set(FIXTURE_ADVISORIES[name]?.rules ?? []);
      unexpected.push(
        ...advisoryRulesFor(name)
          .filter((rule) => !allowed.has(rule))
          .map((rule) => `${name}: ${rule}`)
      );
    }
    expect(unexpected).toEqual([]);
  });

  it('keeps the allowlist honest: every listed rule still fires', () => {
    // Set equality both ways. An entry that stopped firing means the fixture was
    // fixed or the rule changed, and the exemption is now a lie about the file.
    const stale: string[] = [];
    for (const [file, { rules }] of Object.entries(FIXTURE_ADVISORIES)) {
      const firing = new Set(advisoryRulesFor(file));
      for (const rule of rules) {
        if (!firing.has(rule)) stale.push(`${file}: ${rule} is allowlisted but no longer fires`);
      }
    }
    expect(stale).toEqual([]);
  });

  it('every positive fixture produces zero error diagnostics', () => {
    const failures: string[] = [];
    for (const { name } of all) {
      if (INTEGRATION_FIXTURES_WITH_ERRORS.has(basename(name))) continue;
      failures.push(...lintFile(name).messages);
    }
    expect(failures).toEqual([]);
  });

  it('keeps the negative list honest: every entry exists and still errors', () => {
    // Take an entry away and the check above must fail. A listed fixture that
    // was deleted, or that someone fixed, exempts nothing and has silently
    // stopped being a negative test. Existence is checked first, so a deleted
    // entry reports as stale rather than as an ENOENT out of the linter.
    const byBasename = new Map(all.map(({ name }) => [basename(name), name]));
    const stale: string[] = [];
    for (const file of INTEGRATION_FIXTURES_WITH_ERRORS) {
      const name = byBasename.get(file);
      if (name === undefined) {
        stale.push(`${file}: listed but no longer in scenes/fixtures`);
      } else if (lintFile(name).errors === 0) {
        stale.push(`${file}: listed as a negative fixture but produces no error`);
      }
    }
    expect(stale).toEqual([]);
  });

  it('puts every diagnostic on a line, and a rule diagnostic on the heading of the node it names', () => {
    // A host marks a line only where a diagnostic names one, so a finding with none
    // is shown as one about the whole file. No finding here is about the whole file.
    const misplaced: string[] = [];
    let checkedRuleDiagnostics = 0;
    for (const { path, name: file } of all) {
      const text = readFileSync(path, 'utf8').split(/\r?\n/);
      for (const d of diagnosticsFor(file)) {
        const line = d.location?.line;
        if (line === undefined) {
          misplaced.push(`${file}: ${d.ruleName} carries no line`);
          continue;
        }
        if (isUndeclaredRuleName(d.ruleName)) continue;
        checkedRuleDiagnostics++;
        const heading = parseHeading(text[line - 1] ?? '');
        if (heading?.type !== 'node' || (heading.attributes.name ?? '') !== d.nodeName) {
          misplaced.push(`${file}:${line}: ${d.ruleName} names '${d.nodeName}', and this is not its heading`);
        }
      }
    }
    expect(misplaced).toEqual([]);
    expect(checkedRuleDiagnostics).toBeGreaterThan(0);
  });

  it('keeps a negative fixture, so the checks above have a subject', () => {
    expect(INTEGRATION_FIXTURES_WITH_ERRORS.size).toBeGreaterThan(0);
  });
});
