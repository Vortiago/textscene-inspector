import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixturesDir } from '../../parser/testing/parserKit.js';
import { TscnParserCore } from '../../parser/TscnParserCore.js';
import type { TscnInternalResource } from '../../parser/types.js';
import { HARNESS_UNITS, MIN_SAMPLERS } from '../template/programLimits.testkit.js';
import type { PairedLights, SpecialisedRender } from './packedSpecialisation.js';
import { EVERY_SCREEN_SPACE_EFFECT, VOLUMETRIC_FOG } from './sceneFeatures.testkit.js';
import { textureUnitDropOf } from './textureUnitFit.js';
import {
  BARE,
  DROP_TABLE,
  fitted,
  LIT_BUILDS_TIMEOUT_MS,
  litSamplers,
  litSpatial,
  samplersNow,
} from './textureUnitFit.testkit.js';

/** A node of a fixture, with its properties as the file writes them. */
interface FixtureNode {
  readonly name: string;
  readonly type: string;
  readonly properties: Readonly<Record<string, string>>;
}

/** A fixture of `scenes/fixtures`: the features its scene shows, and the material of each mesh. */
interface SceneFixture {
  readonly render: SpecialisedRender;
  /** The raw properties of the `surface_material_override/0` of the mesh `meshName`. */
  materialOf(meshName: string): Readonly<Record<string, string>>;
}

/** Reads `file` of `scenes/fixtures`. Every positional light of a fixture reaches each of its meshes. */
function readFixture(file: string): SceneFixture {
  const nodes: FixtureNode[] = [];
  const { scene } = new TscnParserCore().parse(
    readFileSync(join(fixturesDir(), file), 'utf8'),
    ({ attributes }, properties) => {
      nodes.push({ name: attributes.name ?? '', type: attributes.type ?? '', properties });
      return null;
    }
  );
  const resourceOf = (value: string | undefined): TscnInternalResource => {
    const resource = scene.internalResources.find(({ id }) => value === `SubResource("${id}")`);
    if (!resource) throw new Error(`expected a sub-resource of ${file}, got ${value}`);
    return resource;
  };
  const nodeNamed = (name: string): FixtureNode => {
    const node = nodes.find((each) => each.name === name);
    if (!node) throw new Error(`expected a node ${name} in ${file}, got none`);
    return node;
  };
  return {
    render: renderOf(nodes, resourceOf(nodeNamed('WorldEnvironment').properties.environment).data),
    materialOf: (meshName) => resourceOf(nodeNamed(meshName).properties['surface_material_override/0']).data,
  };
}

const isOn = (value: string | undefined): boolean => value === 'true';

/** The features that the nodes and the Environment of a fixture show, as the scene's draws read them. */
function renderOf(
  nodes: readonly FixtureNode[],
  environment: Readonly<Record<string, string>>
): SpecialisedRender {
  const ofType = (type: string) => nodes.filter((node) => node.type === type);
  const showsScreenSpace = ['ssr_enabled', 'ssao_enabled', 'ssil_enabled'].some((key) =>
    isOn(environment[key])
  );
  return {
    ...BARE,
    screenSpaceEffects: showsScreenSpace
      ? {
          ...EVERY_SCREEN_SPACE_EFFECT,
          showsOcclusion: isOn(environment.ssao_enabled),
          indirectLight: isOn(environment.ssil_enabled) ? EVERY_SCREEN_SPACE_EFFECT.indirectLight : null,
          reflection: isOn(environment.ssr_enabled) ? EVERY_SCREEN_SPACE_EFFECT.reflection : null,
          // A default half-size trace leaves the colour pass no resolve (`rendering_server.cpp:3812`).
          resolvesReflection: false,
        }
      : undefined,
    volumetricFog: isOn(environment.volumetric_fog_enabled) ? VOLUMETRIC_FOG : undefined,
    holdsDecals: ofType('Decal').length > 0,
    holdsReflectionProbes: ofType('ReflectionProbe').length > 0,
    drawsDirectionalSoftShadows: ofType('DirectionalLight3D').some(castsSoftSunShadow),
    pairedLights: pairedLightsOf([...ofType('OmniLight3D'), ...ofType('SpotLight3D')]),
  };
}

function pairedLightsOf(lights: readonly FixtureNode[]): PairedLights | undefined {
  if (lights.length === 0) return undefined;
  return {
    // `renderer_scene_cull.cpp:1786`: a size alone, with or without a shadow.
    hasSoftShadows: lights.some(({ properties }) => Number(properties.light_size ?? 0) > 0),
    hasProjector: lights.some(({ properties }) => properties.light_projector !== undefined),
  };
}

// `light_storage.cpp:676-686`: a blur of 0 is hard however wide the sun, and 1 is the default.
function castsSoftSunShadow({ properties }: FixtureNode): boolean {
  const blur = Number(properties.shadow_blur ?? 1);
  return isOn(properties.shadow_enabled) && Number(properties.light_angular_distance ?? 0) > 0 && blur > 0;
}

const EVERY_MAP_FIXTURE = readFixture('unit-material-every-map-every-feature.tscn');
const EVERY_FEATURE_FIXTURE = readFixture('unit-standard-material-every-feature.tscn');
const WARP_FIXTURE = readFixture('unit-standard-material-past-16-units.tscn');
const WARP_AT_LIMIT_FIXTURE = readFixture('unit-standard-material-at-16-units.tscn');

/** The program of the mesh `meshName` of `fixture`, fitted to `limit` units. */
const fittedMesh = (fixture: SceneFixture, meshName: string, limit?: number) =>
  fitted(fixture.render, litSpatial(fixture.materialOf(meshName)), limit);

// Line endings normalised: a CRLF checkout ends each table row with `\r`.
const SHADOW_DOC = readFileSync(
  join(import.meta.dirname, '../shadows/directional/directionalShadow.md'),
  'utf8'
).replaceAll('\r\n', '\n');
const UNITS_SECTION = SHADOW_DOC.slice(
  SHADOW_DOC.indexOf('### Texture units'),
  SHADOW_DOC.indexOf('### The other designs')
);

/** The count that `pattern` captures in the texture units section of `directionalShadow.md`. */
function documentedCount(pattern: RegExp): number {
  const [, count] = UNITS_SECTION.match(pattern) ?? [];
  return Number(count);
}

describe('the texture units that directionalShadow.md documents', { timeout: LIT_BUILDS_TIMEOUT_MS }, () => {
  it('counts the samplers of a default StandardMaterial3D in a scene that shows no feature', () => {
    expect(documentedCount(/default StandardMaterial3D declares (\d+) samplers/)).toBe(litSamplers(BARE));
  });

  it('lists each feature with its samplers, in the order a program drops them', () => {
    const rows = [...UNITS_SECTION.matchAll(/^\| ([^|]+) \| (\d+) \|$/gm)].map(([, name, samplers]) => [
      name,
      Number(samplers),
    ]);

    expect(rows).toEqual(DROP_TABLE);
  });

  it('counts the samplers that a lightmap adds to a draw', () => {
    const lightmapSamplers = litSamplers({ ...BARE, usesLightmap: true }) - litSamplers(BARE);

    expect(documentedCount(/lightmapped draw declares (\d+) more samplers/)).toBe(lightmapSamplers);
  });
});

describe('the fixtures past the texture units of a device', { timeout: LIT_BUILDS_TIMEOUT_MS }, () => {
  it('draws the ball of every map under every Godot 4.6.3 feature without SSR alone', () => {
    expect(textureUnitDropOf(fittedMesh(EVERY_MAP_FIXTURE, 'Ball', HARNESS_UNITS))?.features).toEqual([
      'SSR',
    ]);
  });

  it('draws the default floor of that fixture with every feature', () => {
    expect(textureUnitDropOf(fittedMesh(EVERY_MAP_FIXTURE, 'Floor', HARNESS_UNITS))).toBeNull();
  });

  it('draws the ball of a normal, an AO and an emission map under every Godot 4.6.3 feature whole', () => {
    expect(textureUnitDropOf(fittedMesh(EVERY_FEATURE_FIXTURE, 'Ball', HARNESS_UNITS))).toBeNull();
  });

  it('drops the first features in their order from that ball on a 16-unit device', () => {
    expect(textureUnitDropOf(fittedMesh(EVERY_FEATURE_FIXTURE, 'Ball'))).toEqual({
      features: ['SSR', 'SSIL', 'SSAO', 'volumetric fog', 'decals'],
      limit: MIN_SAMPLERS,
    });
  });

  it('draws the ball of the D3D11 WARP fixture without SSR alone on a 16-unit device', () => {
    expect(textureUnitDropOf(fittedMesh(WARP_FIXTURE, 'Ball'))?.features).toEqual(['SSR']);
  });

  it('builds the ball of the D3D11 WARP fixture at the limit with the samplers of a 16-unit device (edge case)', () => {
    expect(samplersNow(fittedMesh(WARP_AT_LIMIT_FIXTURE, 'Ball'))).toBe(MIN_SAMPLERS);
  });

  it('draws the ball of the D3D11 WARP fixture at the limit whole on a 16-unit device (edge case)', () => {
    expect(textureUnitDropOf(fittedMesh(WARP_AT_LIMIT_FIXTURE, 'Ball'))).toBeNull();
  });
});
