/**
 * A program input reaches a material through `materialProgramInputs()` or not
 * at all: three bakes it into the program source at first compile, so a later
 * write changes the material and not the shader (`materialProgramInputs.ts`).
 * Test files are out of scope: they build materials to drive an assertion.
 */
import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { repoRoot } from '../parser/testing/parserKit';
import { ShadowCastingSetting } from '../godot/rendering/rendering';
import { extraDrawProps } from './materials/extraDraw';
import { drawHookProps, shadowCastingEffects } from './shadowCasting';
import { decomposeForR3F, node3dGroupSpread } from './nodeTransform';
import { parseTransform3D } from '../utils/transform';
import type { JsxTag } from './testing/sourceScan';
import {
  callSites,
  isProductionSource,
  jsxTags,
  offendingLines,
  repoPath,
  walkSources,
} from './testing/sourceScan';

/** The whole repo's own source. `scripts/` counts: it renders too. */
const SCANNED_ROOTS = ['apps', 'packages', 'scripts'];
const SOURCES = walkSources(
  SCANNED_ROOTS.map((dir) => resolve(repoRoot(), dir)),
  isProductionSource
);

/** TypeScript parses JSX in `.tsx` only, so a `<…>` match in a `.ts` file is a string or prose. */
const JSX_SOURCES = SOURCES.filter(({ file }) => file.endsWith('.tsx'));

/**
 * The renderer's JSX: every R3F element lives inside a `<Canvas>` built in this
 * package, and outside it a lower-case element is a DOM `<div>` with no material
 * slot. Scoped by corpus, not by tag name: a name list would have to track
 * three's and R3F's element sets.
 */
const CORE_SOURCE_ROOT = 'packages/textscene-core/src';
const RENDERER_JSX = JSX_SOURCES.filter(({ file }) => repoPath(file).startsWith(`${CORE_SOURCE_ROOT}/`));

/** Any R3F material element: `meshBasicMaterial`, `shaderMaterial`, `pointsMaterial` and so on. */
const MATERIAL_TAG = /<[a-z][A-Za-z0-9]*Material(?![A-Za-z0-9])/;

// `<xMaterial ref={r} key={p.key} {...p.props} />`: a ref holds no program input, one bag gives both.
const FACTORY_TAG =
  /^<[a-z][A-Za-z0-9]*Material (?:ref=\{[A-Za-z0-9_$.]+\} )?key=\{([A-Za-z0-9_$.]+)\.key\} \{\.\.\.([A-Za-z0-9_$.]+)\.props\} \/>$/;

/** Files allowed a raw material element, each with the reason it carries no program input. */
const RAW_TAG_EXEMPTIONS: Readonly<Record<string, string>> = {
  'packages/textscene-core/src/r3f/spatialShader/SpatialShaderSlot.tsx':
    'the hidden surface: a `meshBasicMaterial` whose only prop is `visible={false}`, so nothing bakes into a program',
};

/** Every material element in the file, each read to its own `>`. */
const materialTags = (source: string): JsxTag[] => jsxTags(source, MATERIAL_TAG);

/** The already-read tags that do not take both halves from one factory result. */
function offendingTagLines(tags: readonly JsxTag[]): number[] {
  return tags
    .filter(({ tag }) => {
      const factory = FACTORY_TAG.exec(tag);
      return !factory || factory[1] !== factory[2];
    })
    .map(({ line }) => line);
}

/** Material elements that do not take their key and their props from one factory result. */
export function rawMaterialTagLines(source: string): number[] {
  return offendingTagLines(materialTags(source));
}

/**
 * A lower-case element, whose props R3F's reconciler reads, could hold a
 * material with no material tag. A component's own body is scanned in its own
 * turn. The name may end the line, since a multi-line element opens that way.
 */
const HOST_TAG = /<[a-z][A-Za-z0-9]*(?=[\s/>]|$)/;

/** The same shape anchored, to ask an already-read tag what it is. */
const MATERIAL_TAG_HEAD = new RegExp(`^${MATERIAL_TAG.source}`);
const PRIMITIVE_TAG_HEAD = /^<primitive(?![A-Za-z0-9])/;

/** `material={…}`, and the pierced `material-transparent={…}` that writes through one. */
const MATERIAL_PROP = /(?:^|\s)material(?:-[A-Za-z0-9-]+)?=/;
/** A spread names nothing, so nothing can be proven about what it carries. */
const SPREAD = /\{\.\.\./g;

/**
 * Prop helpers whose return a test below proves holds no material slot, each with a sample return.
 * A spread of a call to one is not an offence.
 */
const SHEARED_BASIS = parseTransform3D('Transform3D(1, 0, 0, 0.6, 1, 0, 0, 0, 1, 0, 0, 0)');
const SLOT_FREE_PROP_HELPERS: Readonly<Record<string, object>> = {
  drawHookProps: drawHookProps(shadowCastingEffects(ShadowCastingSetting.ON)),
  extraDrawProps: extraDrawProps(),
  node3dGroupSpread: node3dGroupSpread(decomposeForR3F(SHEARED_BASIS)),
};
const SLOT_FREE_SPREAD = new RegExp(
  `\\{\\.\\.\\.(?:${Object.keys(SLOT_FREE_PROP_HELPERS).join('|')})\\(`,
  'g'
);
/** The props through which R3F could mount a material: `material…`, `object` and `attach`. */
const MATERIAL_SLOT_KEY = /^(?:material|object$|attach$)/;

/** Whether `tag` spreads anything other than a slot-free prop helper's return. */
function spreadsUnproven(tag: string): boolean {
  return (tag.match(SPREAD)?.length ?? 0) > (tag.match(SLOT_FREE_SPREAD)?.length ?? 0);
}
/** `attach="…"`: the only spelling that says which slot a `<primitive>` lands in. */
const LITERAL_ATTACH = /(?:^|\s)attach="([^"]*)"/;

/** Which of the three an offence is. Each is asserted still live below. */
type OffTagShape = 'material prop' | 'spread' | 'unslotted primitive';
const OFF_TAG_SHAPES: readonly OffTagShape[] = ['material prop', 'spread', 'unslotted primitive'];

/** Whether a host element mounts a material by a spelling other than a material tag. */
function offTagShape(tag: string): OffTagShape | null {
  if (MATERIAL_TAG_HEAD.test(tag)) return null; // the factory spelling owns these
  if (MATERIAL_PROP.test(tag)) return 'material prop';
  if (spreadsUnproven(tag)) return 'spread';
  if (!PRIMITIVE_TAG_HEAD.test(tag)) return null;
  // R3F derives a missing `attach` from the object (`isMaterial`), so an
  // unnamed slot is the material slot. A computed `attach={a}` cannot be read.
  const attach = LITERAL_ATTACH.exec(tag);
  return attach === null || attach[1]!.startsWith('material') ? 'unslotted primitive' : null;
}

export interface OffTagMount {
  readonly line: number;
  readonly shape: OffTagShape;
}

/** Host elements that could mount a material outside a material tag. One entry per element. */
export function offTagMounts(source: string): OffTagMount[] {
  return jsxTags(source, HOST_TAG).flatMap(({ line, tag }) => {
    const shape = offTagShape(tag);
    return shape ? [{ line, shape }] : [];
  });
}

/**
 * Files allowed to mount off-tag, each with the reason it cannot suffer the
 * defect: it mounts no material, or one that is fresh per input change. A file
 * that stops matching fails the staleness check below.
 */
const OFF_TAG_EXEMPTIONS: Readonly<Record<string, string>> = {
  'packages/textscene-core/src/r3f/canvasShader/CanvasShaderSlot.tsx':
    "the translated material of a user's canvas_item shader: memoised on the shader text and the project options, disposed on replacement, with its parameters written to its uniforms",
  'packages/textscene-core/src/r3f/spatialShader/SpatialShaderSlot.tsx':
    "the translated material of a user's spatial shader: memoised on the shader text and the project options, disposed on replacement, with its parameters written to its uniforms",
  'packages/textscene-core/src/r3f/lighting2d/PointLightQuads.tsx':
    'the light quad: one material per light per parameter set, memoised on every input and disposed on replacement, so a changed input arrives as a new material',
  'packages/textscene-core/src/nodes/3d/csg/CsgPrimitive.tsx':
    'spreads the shared Node3D transform bag onto a `<group>`, which has no material slot',
  'packages/textscene-core/src/nodes/3d/lights/shared/lightHelpers.tsx':
    'mounts a THREE light helper — an Object3D, added as a child',
  'packages/textscene-core/src/nodes/3d/lights/shared/lightShared.tsx':
    "mounts the light's aim target — an empty Object3D, added as a child",
  'packages/textscene-core/src/r3f/components/CanvasItemGroup.tsx':
    'passes its caller props through to a `<group>`, typed as R3F group props, which carry no material',
  'packages/textscene-core/src/r3f/controls/native/text/TextRunMesh.tsx':
    'one material per built text run, replaced and disposed together with the run geometry it was built with',
  'packages/textscene-core/src/r3f/internal/glb-scene-root/Component.tsx':
    'mounts the per-consumer GLB Object3D clone; the surfaces inside it keep the materials the loader gave them',
  'packages/textscene-core/src/r3f/lighting2d/fullScreenQuad.tsx':
    'the light pass quad: its callers hand it the accumulator seed, with fixed shaders and one uniform, or a directional light material, memoised on every input and disposed on replacement',
  'packages/textscene-core/src/r3f/parentSpaceScope.tsx':
    'mounts the world root, a bare Object3D that R3F adds as a child and never routes to a material slot',
  'packages/textscene-core/src/r3f/preview/PreviewSun.tsx':
    "mounts the preview sun's aim target — an empty Object3D, added as a child",
};

/** `new THREE.SomethingMaterial(`: a `BoundNodeMaterial` emits its stages again at each specialisation. */
const MATERIAL_CONSTRUCTOR = /\bnew\s+(?:THREE\.)?(?!BoundNodeMaterial\b)[A-Za-z0-9_]*Material\s*\(/;

export function materialConstructorLines(source: string): number[] {
  return offendingLines(source, MATERIAL_CONSTRUCTOR);
}

/**
 * Files allowed to construct a material, each with the reason it cannot suffer
 * the defect: fresh per input change, or never mutated. `canvasItemFacing.ts` is
 * absent because its `new THREE.ShaderMaterial({…})` is inside a doc comment.
 */
const IMPERATIVE_EXEMPTIONS: Readonly<Record<string, string>> = {
  'packages/textscene-core/src/shaders/shadows/shadowSubmission.ts':
    'one invisible material for uploading geometry to three, with no program inputs from the scene and no changes after construction',
  'packages/textscene-core/src/r3f/meshes/sharedInstances.ts':
    'the empty material of the raycast scratch meshes, never drawn and never mutated',
  'packages/textscene-core/src/shaders/effects/subsurfaceScattering/specularMergeDraw.ts':
    'the specular merge pass material, built once from the template and drawn offscreen, never added to a scene',
  'packages/textscene-core/src/shaders/effects/toneMapDraw.ts':
    'the tone map pass material of one variant, built once from the template and drawn offscreen, never added to a scene',
  'packages/textscene-core/src/nodes/3d/particles/volume/useHeightFieldTexture.ts':
    'the height pass material, built once with its shaders fixed and drawn only as the override of an offscreen height render',
  'packages/textscene-core/src/shaders/canvas/canvasOcclusion.ts':
    'the two occluder pass materials of a 2D shadow atlas, built once with their shaders fixed and never drawn through React; a draw moves only their push constants',
  'packages/textscene-core/src/r3f/directionalShadow/twoByteFilterProbe.ts':
    'the filter probe: one pixel drawn offscreen once per renderer in a throwaway scene, disposed in the same call',
  'packages/textscene-core/src/r3f/gameView/presentRootTarget.ts':
    'the two present materials of a renderer, built once and never drawn through React; a frame moves only their `map`',
  'packages/textscene-core/src/r3f/fullScreenPass.ts':
    'one material per call, its shaders fixed at construction and owned by the caller that draws it; callers move only uniforms, and each `defines` change, the sky radiance layout and the volumetric fog integrate depth, sets `needsUpdate`',
  'packages/textscene-core/src/resources/sky/cubemapFilterShader.ts':
    'the two radiance cube filter passes of one sky, built once with fixed shaders and disposed with the cube; a bake moves only uniforms',
  'packages/textscene-core/src/shaders/pipeline/opaqueSentinel.ts':
    "an opaque-list sentinel's material, which writes nothing and is never mutated",
  'packages/textscene-core/src/r3f/controls/native/text/canvasTextPainter.ts':
    'one material per built text run, replaced and disposed together with its geometry; its single `defines` write happens before the material has ever been rendered',
  'packages/textscene-core/src/r3f/materials/useOneSurfaceStartingMaterial.ts':
    'one invisible stand-in that hides the draw groups another surface draw owns; three skips an invisible group material, so it is never rendered, so never compiled',
  'packages/textscene-core/src/r3f/csg/evaluateCsgPlan.ts':
    'per-surface sentinels handed to the CSG library so it can group faces — never rendered, so never compiled',
  'packages/textscene-core/src/r3f/lighting2d/lightSeedQuad.tsx':
    'the accumulator seed quad: fixed shaders, one uniform, one instance per accumulator',
  'packages/textscene-core/src/r3f/positionalShadow/atlasDepthMaterials.ts':
    'one depth material per light kind for the whole app, its program fixed at construction and never mutated',
  'packages/textscene-core/src/shaders/shadows/positional/omniShadowCopy.ts':
    'one copy material per omni copy, its nodes fixed at construction, so only uniform values move',
  'packages/textscene-core/src/shaders/shadows/shadowPassHooks.ts':
    'three’s own depth for a plain app’s non-Godot casters, one for the whole app and never mutated',
  'packages/textscene-core/src/r3f/lighting2d/directionalLightQuad.ts':
    'one material per light per parameter set, memoised on every input including the shadow `defines` and disposed on replacement',
  'packages/textscene-core/src/r3f/lighting2d/lightQuad.ts':
    'one material per light per parameter set, memoised on every input including the shadow `defines` and disposed on replacement',
  'packages/textscene-core/src/r3f/components/SelectionHighlight.tsx':
    'the selection box lines, one for the whole app with fixed inputs and never mutated',
};

/**
 * Assignment into a material slot, where no factory or `key` can see it. Each
 * sibling slot is a material three compiles for a pass of its own. The slot is
 * the unit, never the value's name, and `.materials` is not a slot.
 */
const MATERIAL_ASSIGNMENT =
  /\.(?:material|overrideMaterial|customDepthMaterial|customDistanceMaterial)(?![A-Za-z0-9_])\s*(?:\[[^\]]*\]\s*)?=(?!=)/;

export function materialAssignmentLines(source: string): number[] {
  return offendingLines(source, MATERIAL_ASSIGNMENT);
}

/**
 * Each mesh-like mapped to the argument count that carries no material, from
 * three's own constructors: `Sprite` takes its material first and `BatchedMesh`
 * fourth. Read by position, since an argument names nothing at the call site.
 */
const MESH_LIKE_ARITY: Readonly<Record<string, number>> = {
  Mesh: 1,
  InstancedMesh: 1,
  SkinnedMesh: 1,
  BatchedMesh: 3,
  Points: 1,
  Line: 1,
  LineSegments: 1,
  LineLoop: 1,
  Sprite: 0,
};

const MESH_LIKE_CONSTRUCTOR = new RegExp(
  `\\bnew\\s+(?:THREE\\.)?(${Object.keys(MESH_LIKE_ARITY).join('|')})\\s*\\(`
);

export interface MeshArgumentMount {
  readonly line: number;
  /** The class whose material argument was filled. Asserted live below. */
  readonly mesh: string;
}

/** Mesh-likes constructed with a material argument. One entry per call. */
export function meshArgumentMounts(source: string): MeshArgumentMount[] {
  return callSites(source, MESH_LIKE_CONSTRUCTOR).flatMap(({ line, callee, args }) => {
    const mesh = MESH_LIKE_CONSTRUCTOR.exec(callee)![1]!;
    return args.length > MESH_LIKE_ARITY[mesh]! ? [{ line, mesh }] : [];
  });
}

/**
 * Files allowed to assign into a material slot, each with its reason. Separate
 * from the constructor list: a file cleared to build a material is not cleared
 * to mount one.
 */
const ASSIGNED_MOUNT_EXEMPTIONS: Readonly<Record<string, string>> = {
  'packages/textscene-core/src/shaders/shadows/shadowList.ts':
    'a draw record retains its source material for the run key until the list clears, without assigning it to a mesh',
  'packages/textscene-core/src/shaders/shadows/shadowRecords.ts':
    'selects the program that can bind the prepared range for one shadow draw and clears the reference after the draw',
  'packages/textscene-core/src/shaders/uniforms/uniformBlock.ts':
    'clears the program selection on the uniform ranges when a pass ends, without changing a mesh slot',
  'packages/textscene-core/src/r3f/meshes/sharedInstances.ts':
    'lends the raycast scratch mesh, which is not React state, the material of the draw it tests, and takes it back in the same call',
  'packages/textscene-core/src/shaders/pipeline/nodeFrameScope.ts':
    'gives the node frame of three the material of the draw around a render back, so no mesh slot ever changes',
  'packages/textscene-core/src/shaders/pipeline/passReplay.ts':
    'names the material it redraws to the node frame for one replay, as three does in its own render, so no mesh slot ever changes',
  'packages/textscene-core/src/nodes/3d/particles/volume/useHeightFieldTexture.ts':
    'lends the scene the height pass material as its override for one offscreen draw, since three has no per-render object filter, and gives the old override back after it, so no mount ever sees the swap',
  'packages/textscene-core/src/shaders/canvas/canvasShadowAtlas.ts':
    'puts an occluder pass material on the atlas’s own mesh, which is not React state, so there is no mount to key',
  'packages/textscene-core/src/shaders/canvas/canvasSdf.ts':
    'puts an occluder pass material on the SDF’s own mesh, which is not React state, so there is no mount to key',
  'packages/textscene-core/src/r3f/gameView/presentRootTarget.ts':
    'puts one of its two present materials on its own quad, which is not React state, so there is no mount to key',
  'packages/textscene-core/src/r3f/fullScreenPass.ts':
    'lends the shared quad, which is not React state, the material of the pass it draws, each built with its shaders fixed at construction, so only uniforms and `needsUpdate`-flagged `defines` move',
  'packages/textscene-core/src/resources/sky/cubeRadiance.ts':
    'puts the copy or the filter pass on its own offscreen quad, which is not React state, so there is no mount to key',
  'packages/textscene-core/src/shaders/shadows/positional/omniShadowCopy.ts':
    'puts the copy material on its own offscreen quad, which is not React state, so there is no mount to key',
  'packages/textscene-core/src/shaders/shadows/positional/atlasDepthPass.ts':
    'lends each caster, which is not React state, the atlas depth material for one shadow draw and gives its own back after it, so no mount ever sees the swap',
  'packages/textscene-core/src/r3f/materials/swappedMaterials.ts':
    'puts one of a surface’s two mounted materials on its mesh, each keyed by its own mount, so a swap changes which material draws and never a program input of one',
  'packages/textscene-core/src/resources/formats/glb/surfaceMaterials.ts':
    'the GLB slot writer: `forEachSurfaceMaterial` hands `cloneWithMaterials` the setter for each surface of a loaded GLB, which is not React state, so there is no mount to key',
  'packages/textscene-core/src/resources/formats/glb/pointAndLineMaterials.ts':
    "puts the glTF's own material on a point or line surface while the GLB loads, which GlbSurface reads and replaces before the first draw",
  'packages/textscene-core/src/r3f/components/WorldBoxHelper.ts':
    'puts the caller’s fixed selection lines on a box helper, which is not React state, so there is no mount to key',
};

/**
 * Files allowed to construct a mesh-like around a material, on the same terms
 * and separate from both lists above for the same reason.
 */
const CONSTRUCTED_MOUNT_EXEMPTIONS: Readonly<Record<string, string>> = {
  'packages/textscene-core/src/shaders/shadows/shadowSubmission.ts':
    'a mesh per source geometry in the shadow pass, outside React, whose fixed invisible material stops three before it draws',
  'packages/textscene-core/src/r3f/meshes/sharedInstances.ts':
    'the raycast scratch meshes: built once around an empty material, never added to a scene',
  'packages/textscene-core/src/r3f/meshes/skinnedRaycast.ts':
    'picks posed vertices on the CPU with empty material lists, never adding the scratch objects to a scene',
  'packages/textscene-core/src/shaders/effects/subsurfaceScattering/specularMergeDraw.ts':
    'the triangle of the specular merge pass, drawn offscreen into the world buffer and never added to a scene',
  'packages/textscene-core/src/shaders/effects/toneMapDraw.ts':
    'the triangle of the tone map pass, drawn offscreen by the post-process chain and never added to a scene, so the material never passes through React',
  'packages/textscene-core/src/r3f/canvasShader/canvasShaderDraw.ts':
    "the rect of a user's canvas_item shader: built once per material and texture, mounted as a primitive, and disposed on replacement",
  'packages/textscene-core/src/r3f/directionalShadow/twoByteFilterProbe.ts':
    'the filter probe: one pixel drawn offscreen once per renderer in a throwaway scene, disposed in the same call',
  'packages/textscene-core/src/r3f/gameView/presentRootTarget.ts':
    'the present quad: built once per renderer and drawn outside React, so the material never passes through it',
  'packages/textscene-core/src/shaders/pipeline/opaqueSentinel.ts':
    'an opaque-list sentinel: its material writes nothing and is never mutated, and its owner removes it with its scene',
  'packages/textscene-core/src/shaders/sky/transpileSky.ts':
    'the sky triangle of the shader package, which a plain three.js app with no React adds to its scene; the caller owns and disposes it',
  'packages/textscene-core/src/shaders/canvas/canvasAttributes.ts':
    'the canvas draws of the shader package, which a plain three.js app with no React adds to its scene; the caller owns and disposes them',
  'packages/textscene-core/src/shaders/template/compute/passMesh.ts':
    'the offscreen triangles and points of the shader package, whose materials React never mounts',
  'packages/textscene-core/src/r3f/spatialShader/pointSurface.ts':
    'the points child of a spatial shader: the attach that R3F calls hands it the material React built, and the detach removes it',
  'packages/textscene-core/src/resources/formats/glb/surfacePrimitives.ts':
    "a glTF line strip as its segments: it keeps the loader's material, which GlbSurface reads and replaces before the first draw",
  'packages/textscene-core/src/resources/formats/glb/pointAndLineMaterials.ts':
    'a mesh that asks GLTFLoader for the material a triangle surface gets, never added to a scene',
};

/**
 * A 3D texture sample reads the viewport's mipmap bias only when its material carries the
 * viewport marker (`godotMipmapBias.ts`). A 3D call of the plain factory leaves the marker
 * off, so these files are the ones that may call it, each with the reason it samples no
 * viewport-biased texture.
 */
const PLAIN_FACTORY_CALL = /\b(?:materialProgramInputs|injectProgram)\b\s*(?:<[^>(]*>)?\(/;
const VIEWPORT_SCOPES = ['nodes/3d/', 'resources/'].map((dir) => `${CORE_SOURCE_ROOT}/${dir}`);
const PLAIN_FACTORY_EXEMPTIONS: Readonly<Record<string, string>> = {
  'packages/textscene-core/src/nodes/3d/navigationregion3d/Component.tsx':
    'the untextured navigation faces of the editor outline',
};

/** The only files that name the marker: its owner and the factory. */
const MARKER_USERS = new Set(
  ['r3f/materials/godotMipmapBias.ts', 'r3f/materialProgramInputs.ts'].map(
    (file) => `${CORE_SOURCE_ROOT}/${file}`
  )
);
const MARKER_NAME = /\bviewportSamplersUserData\b/;

/** One walk per shape, over its corpus. An assignment or a `new` reads the whole repo. */
const TAGS = JSX_SOURCES.map(({ file, source }) => ({ file, tags: materialTags(source) }));
const CONSTRUCTOR_SITES = SOURCES.map(({ file, source }) => ({
  file,
  lines: materialConstructorLines(source),
})).filter(({ lines }) => lines.length > 0);
const ASSIGNMENT_SITES = SOURCES.map(({ file, source }) => ({
  file,
  lines: materialAssignmentLines(source),
})).filter(({ lines }) => lines.length > 0);
const MESH_ARGUMENT_SITES = SOURCES.map(({ file, source }) => ({
  file,
  mounts: meshArgumentMounts(source),
})).filter(({ mounts }) => mounts.length > 0);
const OFF_TAG_SITES = RENDERER_JSX.map(({ file, source }) => ({
  file,
  mounts: offTagMounts(source),
})).filter(({ mounts }) => mounts.length > 0);
const PLAIN_FACTORY_SITES = SOURCES.filter(({ file }) =>
  VIEWPORT_SCOPES.some((scope) => repoPath(file).startsWith(scope))
)
  .map(({ file, source }) => ({ file, lines: offendingLines(source, PLAIN_FACTORY_CALL) }))
  .filter(({ lines }) => lines.length > 0);
const MARKER_SITES = SOURCES.map(({ file, source }) => ({
  file,
  lines: offendingLines(source, MARKER_NAME),
})).filter(({ lines }) => lines.length > 0);
/** Every host element the off-tag scan read, offending or not. */
const HOST_TAG_COUNT = RENDERER_JSX.reduce((n, { source }) => n + jsxTags(source, HOST_TAG).length, 0);

describe('Material factory conformance', () => {
  it('writes no material element outside the factory spelling', () => {
    const offenders = TAGS.filter(({ file }) => RAW_TAG_EXEMPTIONS[repoPath(file)] === undefined).flatMap(
      ({ file, tags }) => offendingTagLines(tags).map((line) => `${repoPath(file)}:${line}`)
    );

    expect(
      offenders,
      `a program input assigned to a mounted material never reaches the shader — take both halves from materialProgramInputs(): <someMaterial key={program.key} {...program.props} />: ${offenders.join(', ')}`
    ).toEqual([]);
  });

  it('constructs no material imperatively outside the named exemptions', () => {
    const offenders = CONSTRUCTOR_SITES.filter(
      ({ file }) => IMPERATIVE_EXEMPTIONS[repoPath(file)] === undefined
    ).flatMap(({ file, lines }) => lines.map((line) => `${repoPath(file)}:${line}`));

    expect(
      offenders,
      `an imperatively built material has no key to remount it — render it from materialProgramInputs(), or add it to IMPERATIVE_EXEMPTIONS with the reason it cannot go stale: ${offenders.join(', ')}`
    ).toEqual([]);
  });

  it('assigns no material into a slot outside the named exemptions', () => {
    const offenders = ASSIGNMENT_SITES.filter(
      ({ file }) => ASSIGNED_MOUNT_EXEMPTIONS[repoPath(file)] === undefined
    ).flatMap(({ file, lines }) => lines.map((line) => `${repoPath(file)}:${line}`));

    expect(
      offenders,
      `a material assigned into a slot reaches three with no key to remount it — render it from materialProgramInputs(), or add it to ASSIGNED_MOUNT_EXEMPTIONS with the reason it cannot go stale: ${offenders.join(', ')}`
    ).toEqual([]);
  });

  it('constructs no mesh around a material outside the named exemptions', () => {
    const offenders = MESH_ARGUMENT_SITES.filter(
      ({ file }) => CONSTRUCTED_MOUNT_EXEMPTIONS[repoPath(file)] === undefined
    ).flatMap(({ file, mounts }) => mounts.map(({ line, mesh }) => `${repoPath(file)}:${line} (${mesh})`));

    expect(
      offenders,
      `a material passed to a mesh constructor is mounted before React ever sees it — render it from materialProgramInputs(), or add it to CONSTRUCTED_MOUNT_EXEMPTIONS with the reason it cannot go stale: ${offenders.join(', ')}`
    ).toEqual([]);
  });

  it('mounts no material off the tag outside the named exemptions', () => {
    const offenders = OFF_TAG_SITES.filter(
      ({ file }) => OFF_TAG_EXEMPTIONS[repoPath(file)] === undefined
    ).flatMap(({ file, mounts }) => mounts.map(({ line, shape }) => `${repoPath(file)}:${line} (${shape})`));

    expect(
      offenders,
      `a material mounted through a \`material\` prop, a spread or an unslotted \`<primitive>\` never passes the factory — render it from materialProgramInputs(), or add it to OFF_TAG_EXEMPTIONS with the reason it cannot go stale: ${offenders.join(', ')}`
    ).toEqual([]);
  });

  it('calls the plain factory in 3D only where no viewport-biased texture is sampled', () => {
    const offenders = PLAIN_FACTORY_SITES.filter(
      ({ file }) => PLAIN_FACTORY_EXEMPTIONS[repoPath(file)] === undefined
    ).flatMap(({ file, lines }) => lines.map((line) => `${repoPath(file)}:${line}`));

    expect(
      offenders,
      `a 3D material built without the viewport marker ignores texture_mipmap_bias: call viewportProgramInputs(), or add the file to PLAIN_FACTORY_EXEMPTIONS with its reason. Found: ${offenders.join(', ')}`
    ).toEqual([]);
  });

  it('keeps no plain-factory exemption that has stopped calling the factory', () => {
    const live = new Set(PLAIN_FACTORY_SITES.map(({ file }) => repoPath(file)));
    const stale = Object.keys(PLAIN_FACTORY_EXEMPTIONS).filter((file) => !live.has(file));

    expect(stale, `these exemptions no longer describe anything, so drop them: ${stale.join(', ')}`).toEqual(
      []
    );
  });

  it('writes the viewport marker only through its owner and the factory', () => {
    const offenders = MARKER_SITES.filter(({ file }) => !MARKER_USERS.has(repoPath(file))).flatMap(
      ({ file, lines }) => lines.map((line) => `${repoPath(file)}:${line}`)
    );

    expect(
      offenders,
      `a hand-written marker is a second owner of the rule, so use viewportProgramInputs(): ${offenders.join(', ')}`
    ).toEqual([]);
    const live = new Set(MARKER_SITES.map(({ file }) => repoPath(file)));
    expect(
      [...MARKER_USERS].filter((file) => !live.has(file)),
      'stale marker user'
    ).toEqual([]);
  });

  it('keeps no exemption that has stopped writing a raw material element', () => {
    const live = new Set(
      TAGS.filter(({ tags }) => offendingTagLines(tags).length > 0).map(({ file }) => repoPath(file))
    );
    const stale = Object.keys(RAW_TAG_EXEMPTIONS).filter((file) => !live.has(file));

    expect(stale, `these exemptions no longer describe anything, so drop them: ${stale.join(', ')}`).toEqual(
      []
    );
  });

  it('keeps no exemption that has stopped constructing a material', () => {
    const live = new Set(CONSTRUCTOR_SITES.map(({ file }) => repoPath(file)));
    const stale = Object.keys(IMPERATIVE_EXEMPTIONS).filter((file) => !live.has(file));

    expect(stale, `these exemptions no longer describe anything, so drop them: ${stale.join(', ')}`).toEqual(
      []
    );
  });

  it('keeps no exemption that has stopped assigning into a slot', () => {
    const live = new Set(ASSIGNMENT_SITES.map(({ file }) => repoPath(file)));
    const stale = Object.keys(ASSIGNED_MOUNT_EXEMPTIONS).filter((file) => !live.has(file));

    expect(stale, `these exemptions no longer describe anything, so drop them: ${stale.join(', ')}`).toEqual(
      []
    );
  });

  it('keeps no exemption that has stopped constructing a mesh around a material', () => {
    const live = new Set(MESH_ARGUMENT_SITES.map(({ file }) => repoPath(file)));
    const stale = Object.keys(CONSTRUCTED_MOUNT_EXEMPTIONS).filter((file) => !live.has(file));

    expect(stale, `these exemptions no longer describe anything, so drop them: ${stale.join(', ')}`).toEqual(
      []
    );
  });

  it('keeps no exemption that has stopped mounting off the tag', () => {
    const live = new Set(OFF_TAG_SITES.map(({ file }) => repoPath(file)));
    const stale = Object.keys(OFF_TAG_EXEMPTIONS).filter((file) => !live.has(file));

    expect(stale, `these exemptions no longer describe anything, so drop them: ${stale.join(', ')}`).toEqual(
      []
    );
  });

  it('reads every host element whole — no comment truncates one', () => {
    // The reader drops a comment line only. A comment sharing a line with a
    // prop survives, and a `>` or a lone brace in it ends the read early and
    // hides every prop after it.
    const truncatable = RENDERER_JSX.flatMap(({ file, source }) =>
      jsxTags(source, HOST_TAG)
        .filter(({ tag }) => tag.includes('//'))
        .map(({ line }) => `${repoPath(file)}:${line}`)
    );

    expect(
      truncatable,
      `move the comment onto its own line — the scan below reads these elements only as far as the comment allows: ${truncatable.join(', ')}`
    ).toEqual([]);
  });

  it('would catch a raw material element — the check is not vacuous', () => {
    expect(rawMaterialTagLines('  <meshBasicMaterial key={program.key} {...program.props} />')).toEqual([]);
    expect(
      rawMaterialTagLines('  <meshBasicMaterial ref={keep} key={program.key} {...program.props} />')
    ).toEqual([]);
    expect(rawMaterialTagLines('  return <meshStandardMaterial key={p.key} {...p.props} />;')).toEqual([]);
    expect(
      rawMaterialTagLines('  <lineBasicMaterial\n    key={NAV_EDGES.key}\n    {...NAV_EDGES.props}\n  />')
    ).toEqual([]);
    // The spread a name-based scan cannot see, which is the whole reason for this shape.
    expect(rawMaterialTagLines('  <meshBasicMaterial {...blend} />')).toEqual([1]);
    expect(rawMaterialTagLines('  <meshBasicMaterial {...program.props} />')).toEqual([1]);
    expect(rawMaterialTagLines('  <meshBasicMaterial color={fill} transparent />')).toEqual([1]);
    expect(rawMaterialTagLines('  <shaderMaterial args={[{ vertexShader: V }]} />')).toEqual([1]);
    // Two different bags: the key would describe a material that does not exist.
    expect(rawMaterialTagLines('  <meshBasicMaterial key={a.key} {...b.props} />')).toEqual([1]);
    // A prop value holding a `>` does not close the tag early.
    expect(rawMaterialTagLines('  <meshBasicMaterial visible={a > b} key={p.key} {...p.props} />')).toEqual([
      1,
    ]);
    expect(rawMaterialTagLines('  <meshBasicMaterialish key={p.key} {...p.props} />')).toEqual([]);
    expect(rawMaterialTagLines(' * `<meshBasicMaterial map={tex} />` in a comment is not a use')).toEqual([]);
    expect(rawMaterialTagLines('  <mesh /> // <meshBasicMaterial map={tex} /> in prose')).toEqual([]);
  });

  it('would catch a material mounted off the tag — the check is not vacuous', () => {
    const mounts = (source: string): string[] =>
      offTagMounts(source).map(({ line, shape }) => `${line}:${shape}`);

    // The prop itself, whatever the value is called.
    expect(mounts('  <mesh geometry={g} material={m} />')).toEqual(['1:material prop']);
    expect(mounts('  <mesh\n    material={built[i]}\n    renderOrder={2}\n  />')).toEqual([
      '1:material prop',
    ]);
    // Writing through a mounted material is the same defect one level down.
    expect(mounts('  <mesh material-transparent={true} />')).toEqual(['1:material prop']);
    // A spread could carry `material`, `object` or `attach` and name none of them.
    expect(mounts('  <mesh {...quad} />')).toEqual(['1:spread']);
    // `<primitive>` with no literal slot: R3F reads the slot off the object.
    expect(mounts('  <primitive object={material} />')).toEqual(['1:unslotted primitive']);
    expect(mounts('  <primitive object={m} attach={attach} />')).toEqual(['1:unslotted primitive']);
    expect(mounts('  <primitive object={m} attach="material-1" />')).toEqual(['1:unslotted primitive']);
    // Naming a non-material slot in a literal is what clears a primitive.
    expect(mounts('  <primitive object={geometry} attach="geometry" />')).toEqual([]);
    // One element, one offence, however many shapes it carries.
    expect(mounts('  <primitive object={m} {...rest} attach={a} />')).toEqual(['1:spread']);
    // A named prop helper's return is proven slot-free below, so its spread is not an offence.
    expect(mounts('  <mesh {...drawHookProps(shadow)} {...extraDrawProps()} />')).toEqual([]);
    // Another spread beside it still names nothing.
    expect(mounts('  <mesh {...drawHookProps(shadow)} {...rest} />')).toEqual(['1:spread']);
    // A component of ours takes its props in its own body, which is scanned there.
    expect(mounts('  <SurfaceMaterialSlot source={source} attach={attach} {...maps} />')).toEqual([]);
    // The factory spelling answers to the tag rule, not to this one.
    expect(mounts('  <meshBasicMaterial key={p.key} {...p.props} />')).toEqual([]);
    // A prop value holding a `>` does not close the tag early.
    expect(mounts('  <mesh visible={a > b} material={m} />')).toEqual(['1:material prop']);
    // Neither does a comment line between two props, `>` and lone brace and all.
    expect(mounts('  <mesh\n    ref={r}\n    // a > b, and a { of prose\n    material={m}\n  />')).toEqual([
      '1:material prop',
    ]);
    // A second element on one line cannot hide behind the first.
    expect(mounts('  <group><mesh material={m} /></group>')).toEqual(['1:material prop']);
    // Neither a longer prop name nor a longer tag name is the thing banned.
    expect(mounts('  <mesh materialize={x} />')).toEqual([]);
    expect(mounts('  <primitiveish object={m} />')).toEqual([]);
    expect(mounts(' * `<mesh material={m} />` in a comment is not a use')).toEqual([]);
    expect(mounts('  <group /> // <mesh material={m} /> in prose')).toEqual([]);
  });

  it('would catch an imperative construction — the check is not vacuous', () => {
    expect(materialConstructorLines('  const m = new THREE.MeshBasicMaterial({ map });')).toEqual([1]);
    expect(materialConstructorLines('  return new ShaderMaterial({ vertexShader });')).toEqual([1]);
    expect(materialConstructorLines('  const m = new THREE.MeshPhysicalMaterial();')).toEqual([1]);
    expect(materialConstructorLines('  const by = new Map<string, THREE.Material>();')).toEqual([]);
    expect(
      materialConstructorLines(' * `new THREE.ShaderMaterial({ ... })` in a comment is not a use')
    ).toEqual([]);
    // No opt-out: only the named-file list exempts a construction.
    expect(materialConstructorLines('// safe: fresh every time\nnew THREE.MeshBasicMaterial();')).toEqual([
      2,
    ]);
  });

  it('would catch an assignment into a material slot — the check is not vacuous', () => {
    expect(materialAssignmentLines('  mesh.material = built;')).toEqual([1]);
    expect(materialAssignmentLines('  for (const [m, previous] of restore) m.material = previous;')).toEqual([
      1,
    ]);
    expect(materialAssignmentLines('  node.material[0] = fresh;')).toEqual([1]);
    expect(materialAssignmentLines('  scene.overrideMaterial = depthOnly;')).toEqual([1]);
    expect(materialAssignmentLines('  mesh.customDepthMaterial = shadow;')).toEqual([1]);
    expect(materialAssignmentLines('  mesh.customDistanceMaterial = shadow;')).toEqual([1]);
    // Reading a slot is not mounting into one, and neither is a longer name.
    expect(materialAssignmentLines('  if (mesh.material === built) return;')).toEqual([]);
    expect(materialAssignmentLines('  if (mesh.material !== built) return;')).toEqual([]);
    expect(materialAssignmentLines('  this.materials = createMaterialProcessor();')).toEqual([]);
    expect(materialAssignmentLines('  result.materialPath = properties.material;')).toEqual([]);
    expect(materialAssignmentLines('  const props = { material: built };')).toEqual([]);
    expect(materialAssignmentLines(' * `mesh.material = built` in a comment is not a use')).toEqual([]);
    // No opt-out: only the named-file list exempts an assignment.
    expect(materialAssignmentLines('// safe: fresh every time\nmesh.material = built;')).toEqual([2]);
  });

  it('would catch a material passed to a mesh constructor — the check is not vacuous', () => {
    const mounts = (source: string): string[] =>
      meshArgumentMounts(source).map(({ line, mesh }) => `${line}:${mesh}`);

    expect(mounts('  const mesh = new THREE.Mesh(geometry, material);')).toEqual(['1:Mesh']);
    expect(mounts('  const m = new THREE.InstancedMesh(geometry, material, cells.length);')).toEqual([
      '1:InstancedMesh',
    ]);
    expect(mounts('  return new SkinnedMesh(geometry, built);')).toEqual(['1:SkinnedMesh']);
    expect(mounts('  scene.add(new THREE.Points(geometry, dots));')).toEqual(['1:Points']);
    expect(mounts('  const l = new THREE.LineSegments(geometry, lineMaterial);')).toEqual(['1:LineSegments']);
    // A mounted mesh can fill an initially empty array later. Only named scratch files get an exemption.
    expect(mounts('  new THREE.SkinnedMesh(undefined, []);')).toEqual(['1:SkinnedMesh']);
    expect(mounts('  const p = new THREE.Points(g, []); p.material.push(built);')).toEqual(['1:Points']);
    expect(mounts('  new THREE.LineSegments(geometry, []);')).toEqual(['1:LineSegments']);
    expect(mounts('  new THREE.SkinnedMesh(geometry, [skin]);')).toEqual(['1:SkinnedMesh']);
    expect(mounts('  new THREE.Points(geometry, [dots, extra]);')).toEqual(['1:Points']);
    expect(mounts('  new THREE.LineSegments(geometry, [...materials]);')).toEqual(['1:LineSegments']);
    // Its material is the first argument, so any argument at all is a mount.
    expect(mounts('  const s = new THREE.Sprite(billboard);')).toEqual(['1:Sprite']);
    expect(mounts('  const s = new THREE.Sprite();')).toEqual([]);
    // And a BatchedMesh takes three counts before its material.
    expect(mounts('  new THREE.BatchedMesh(10, 100, 200);')).toEqual([]);
    expect(mounts('  new THREE.BatchedMesh(10, 100, 200, shared);')).toEqual(['1:BatchedMesh']);
    // Geometry alone leaves the slot to three's own default.
    expect(mounts('  const proxy = new THREE.Mesh(receiver.geometry);')).toEqual([]);
    expect(mounts('  next = new THREE.Mesh();')).toEqual([]);
    // A comma inside a nested call does not read as a second argument.
    expect(mounts('  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));')).toEqual([]);
    expect(mounts('  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), pass);')).toEqual(['1:Mesh']);
    // Nor one inside an array, an object literal or a string body.
    expect(mounts('  new THREE.Mesh(merge([a, b]));')).toEqual([]);
    expect(mounts('  new THREE.Mesh(build({ x: 1, y: 2 }));')).toEqual([]);
    expect(mounts("  new THREE.Mesh(cached('res://a,b.mesh'));")).toEqual([]);
    // Read across lines, and a comment line between arguments drops out.
    expect(mounts('  const mesh = new THREE.Mesh(\n    geometry,\n    material\n  );')).toEqual(['1:Mesh']);
    expect(mounts('  new THREE.Mesh(\n    geometry\n    // one, two)\n  );')).toEqual([]);
    // Neither a material class nor a longer class name is the thing banned.
    expect(mounts('  const m = new THREE.MeshBasicMaterial({ map, color });')).toEqual([]);
    expect(mounts('  const m = new THREE.LineDashedMaterial({ scale: 2 });')).toEqual([]);
    expect(mounts('  const g = new MeshBuilder(geometry, material);')).toEqual([]);
    expect(mounts(' * `new THREE.Mesh(geometry, material)` in a comment is not a use')).toEqual([]);
  });

  it.each(Object.entries(SLOT_FREE_PROP_HELPERS))('%s returns no material slot', (_name, props) => {
    expect(Object.keys(props).filter((key) => MATERIAL_SLOT_KEY.test(key))).toEqual([]);
  });

  it('finds every shape in the tree, so no scan can pass vacuously', () => {
    // Each root separately: `packages/` alone would clear the floor, so `apps/`
    // or `scripts/` could drop out of the walk unnoticed.
    for (const dir of SCANNED_ROOTS) {
      expect(
        SOURCES.some(({ file }) => repoPath(file).startsWith(`${dir}/`)),
        dir
      ).toBe(true);
    }
    expect(SOURCES.length).toBeGreaterThanOrEqual(1000);
    // Each renderer subtree separately: `r3f/` alone would clear a total.
    for (const dir of ['nodes', 'r3f', 'resources']) {
      expect(
        RENDERER_JSX.some(({ file }) => repoPath(file).startsWith(`${CORE_SOURCE_ROOT}/${dir}/`)),
        dir
      ).toBe(true);
    }
    expect(RENDERER_JSX.length).toBeGreaterThanOrEqual(120);
    // A regex or reader that stopped matching would read as "no offenders".
    expect(TAGS.flatMap(({ tags }) => tags).length).toBeGreaterThanOrEqual(20);
    expect(CONSTRUCTOR_SITES.flatMap(({ lines }) => lines).length).toBeGreaterThanOrEqual(10);
    expect(ASSIGNMENT_SITES.flatMap(({ lines }) => lines).length).toBeGreaterThanOrEqual(4);
    expect(HOST_TAG_COUNT).toBeGreaterThanOrEqual(260);
    // Only a plain Mesh has a site in the tree. The unit cases above hold up the
    // other classes in the arity table.
    const liveMeshes = new Set(MESH_ARGUMENT_SITES.flatMap(({ mounts }) => mounts.map((m) => m.mesh)));
    expect(liveMeshes.has('Mesh'), 'Mesh').toBe(true);
    // And each off-tag shape separately, against the live tree: they share one
    // scan, so a floor over the total would let two of the three go silent.
    const liveShapes = new Set(OFF_TAG_SITES.flatMap(({ mounts }) => mounts.map((m) => m.shape)));
    for (const shape of OFF_TAG_SHAPES) expect(liveShapes.has(shape), shape).toBe(true);
  });
});
