import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { computePasses } from '../template/compute/computePasses.js';
import { ownTemplateStage } from '../template/link.js';
import { normalizedImages, type Steps } from '../template/compute/normalizedStores.js';
import { printTemplateStage } from '../template/printTemplate.js';
import {
  SSS_PROJECT_DEFAULTS,
  SSS_QUALITIES,
  scattersInProject,
  sssDefines,
} from '../../godot/rendering/environment/subsurfaceScattering.js';

const effectsDir = dirname(fileURLToPath(import.meta.url));

/** An effect template the port dispatches, its defines, and the images Godot stores away from its texel. */
interface Variant {
  readonly path: string;
  readonly defines: string;
  readonly scattered?: readonly string[];
}

const DOWNSAMPLE_MIPS = ['dest_image1', 'dest_image2', 'dest_image3', 'dest_image4'];

const CATALOGUE: readonly Variant[] = [
  // `pos /= ivec2(BLOCK_SIZE)`: one store per group, at the group's texel (luminance_reduce.glsl:75).
  ...['READ_TEXTURE', 'NONE', 'WRITE_LUMINANCE'].map((mode) => ({
    path: 'effects/luminance_reduce.glsl',
    defines: `\n#define ${mode}\n`,
    scattered: ['dest_luminance'],
  })),
  ...['MODE_GEN_BLUR_SIZE', 'MODE_BOKEH_BOX', 'MODE_BOKEH_HEXAGONAL', 'MODE_BOKEH_CIRCULAR'].map((mode) => ({
    path: 'effects/bokeh_dof.glsl',
    defines: `\n#define ${mode}\n#define OUTPUT_WEIGHT\n`,
  })),
  { path: 'effects/bokeh_dof.glsl', defines: '\n#define MODE_COMPOSITE_BOKEH\n' },
  ...['', '#define GLOW_USE_AUTO_EXPOSURE\n'].map((exposure) => ({
    path: 'effects/copy.glsl',
    defines: `\n#define MODE_GAUSSIAN_BLUR\n#define MODE_GLOW\n${exposure}`,
  })),
  ...['', '#define USE_HALF_BUFFERS\n', '#define USE_HALF_SIZE\n'].map((mode) => ({
    path: 'effects/ss_effects_downsample.glsl',
    defines: `\n${mode}`,
  })),
  // A mip level stores at half its level above's texel, in the layer of the invocation's quad (:121-168).
  ...['', '#define GENERATE_FULL_MIPS\n', '#define USE_HALF_SIZE\n'].map((mode) => ({
    path: 'effects/ss_effects_downsample.glsl',
    defines: `\n#define GENERATE_MIPS\n${mode}`,
    scattered: DOWNSAMPLE_MIPS,
  })),
  { path: 'effects/octmap_downsampler.glsl', defines: '\n' },
  { path: 'effects/octmap_roughness.glsl', defines: '\n' },
  // Each invocation finds its level and texel from its index along x (octmap_filter.glsl:69-85).
  ...['', '#define USE_HIGH_QUALITY\n'].flatMap((quality) =>
    ['', '#define USE_TEXTURE_ARRAY\n'].map((layers) => ({
      path: 'effects/octmap_filter.glsl',
      defines: `\n${quality}${layers}`,
      scattered: Array.from({ length: 6 }, (_, level) => `dest_octmap${level}`),
    }))
  ),
  ...[
    '',
    '#define MODE_ODD_WIDTH\n',
    '#define MODE_ODD_HEIGHT\n',
    '#define MODE_ODD_WIDTH\n#define MODE_ODD_HEIGHT\n',
  ].flatMap((mode) =>
    ['screen_space_reflection_downsample', 'screen_space_reflection_hiz'].map((name) => ({
      path: `effects/${name}.glsl`,
      defines: `\n${mode}`,
    }))
  ),
  ...['screen_space_reflection', 'screen_space_reflection_filter', 'screen_space_reflection_resolve'].map(
    (name) => ({ path: `effects/${name}.glsl`, defines: '\n' })
  ),
  { path: 'effects/copy.glsl', defines: '\n#define MODE_MIPMAP\n' },
  // `FLAG_FLIP_Y` moves the store to the mirrored row, which a uniform decides (copy.glsl:220-222).
  { path: 'effects/copy.glsl', defines: '\n#define MODE_SIMPLE_COPY\n', scattered: ['dest_buffer'] },
  ...['', '#define SSAO_BASE\n', '#define ADAPTIVE\n'].map((mode) => ({
    path: 'effects/ssao.glsl',
    defines: `\n${mode}`,
  })),
  ...['GENERATE_MAP', 'PROCESS_MAPA', 'PROCESS_MAPB'].map((mode) => ({
    path: 'effects/ssao_importance_map.glsl',
    defines: `\n#define ${mode}\n`,
  })),
  ...['MODE_NON_SMART', 'MODE_SMART', 'MODE_WIDE'].map((mode) => ({
    path: 'effects/ssao_blur.glsl',
    defines: `\n#define ${mode}\n`,
  })),
  ...['MODE_NON_SMART', 'MODE_SMART', 'MODE_HALF'].map((mode) => ({
    path: 'effects/ssao_interleave.glsl',
    defines: `\n#define ${mode}\n`,
  })),
  ...['', '#define SSIL_BASE\n', '#define ADAPTIVE\n'].map((mode) => ({
    path: 'effects/ssil.glsl',
    defines: `\n${mode}`,
  })),
  ...['GENERATE_MAP', 'PROCESS_MAPA', 'PROCESS_MAPB'].map((mode) => ({
    path: 'effects/ssil_importance_map.glsl',
    defines: `\n#define ${mode}\n`,
  })),
  ...['MODE_NON_SMART', 'MODE_SMART', 'MODE_WIDE'].map((mode) => ({
    path: 'effects/ssil_blur.glsl',
    defines: `\n#define ${mode}\n`,
  })),
  ...['MODE_NON_SMART', 'MODE_SMART', 'MODE_HALF'].map((mode) => ({
    path: 'effects/ssil_interleave.glsl',
    defines: `\n#define ${mode}\n`,
  })),
  ...SSS_QUALITIES.filter((quality) => scattersInProject({ ...SSS_PROJECT_DEFAULTS, quality })).map(
    (quality) => ({
      path: 'effects/subsurface_scattering.glsl',
      defines: sssDefines(quality),
    })
  ),
];

const scatteredImages = ({ path, defines }: Variant) =>
  computePasses(ownTemplateStage(path, 'compute', defines)).flatMap(({ target }) =>
    target.kind === 'scatter' ? target.images : []
  );

/** Each image of `variant` in a normalised format no WebGL 2 target holds, with its steps. */
const normalizedImagesOf = ({ path, defines }: Variant) =>
  normalizedImages(ownTemplateStage(path, 'compute', defines));

/** `round(clamp(value, least, 1.0) * steps) / steps`, as `printTemplateStage` prints it. */
function roundedStore({ steps, least }: Steps): RegExp {
  const lower = least < 0 ? `\\(${least}\\.0\\)` : `${least}\\.0`;
  return new RegExp(`round\\(\\(clamp\\(.*, ${lower}, 1\\.0\\) \\* ${steps}\\.0\\)\\) / ${steps}\\.0\\)`);
}

/** Each `effects/*.glsl` a source file of the shaders folder names. */
function dispatchedTemplates(): Set<string> {
  const shadersDir = join(effectsDir, '..');
  const files = readdirSync(shadersDir, { recursive: true, encoding: 'utf8' }).filter(
    (file) => file.endsWith('.ts') && !file.endsWith('.test.ts')
  );
  const named = files.flatMap((file) =>
    [...readFileSync(join(shadersDir, file), 'utf8').matchAll(/'(effects\/\w+\.glsl)'/g)].map(
      (match) => match[1]!
    )
  );
  return new Set(named);
}

describe('the effect templates the port dispatches', () => {
  it.each(
    CATALOGUE.map((variant) => [variant.path, variant.defines.trim().replaceAll('\n', ' '), variant] as const)
  )(
    "draw a fragment per texel where Godot stores at the invocation's own texel: %s %s",
    (_path, _defines, variant) => {
      const allowed = new Set(variant.scattered);
      expect(scatteredImages(variant).filter((image) => !allowed.has(image))).toEqual([]);
    }
  );

  // Unrounded, the SSIL history settles on another frame after an orbit than on a fresh render.
  it.each(
    CATALOGUE.map((variant) => [variant.path, variant.defines.trim().replaceAll('\n', ' '), variant] as const)
  )('round each store into a normalised image no target holds: %s %s', (_path, _defines, variant) => {
    const images = normalizedImagesOf(variant);
    if (images.size === 0) return;
    const { path, defines } = variant;
    for (const { target, stage } of computePasses(ownTemplateStage(path, 'compute', defines))) {
      // Another target kind stores where this name lookup cannot see: extend it before such a pass lands.
      expect(['image', 'scatter']).toContain(target.kind);
      const stored = target.kind === 'image' ? [target.name] : target.kind === 'scatter' ? target.images : [];
      for (const image of stored.filter((name) => images.has(name)))
        expect(printTemplateStage(stage), image).toMatch(roundedStore(images.get(image)!));
    }
  });

  it('have their normalised images that no target holds in the SSIL passes alone', () => {
    const withImages = CATALOGUE.filter((variant) => normalizedImagesOf(variant).size > 0).map(
      ({ path }) => path
    );
    expect(new Set(withImages)).toEqual(
      new Set(['effects/ssil.glsl', 'effects/ssil_blur.glsl', 'effects/ssil_interleave.glsl'])
    );
    expect(withImages).toHaveLength(9);
  });

  it('are all in the catalogue, but the tone map and the specular merge, which are draws', () => {
    const draws = ['effects/tonemap.glsl', 'effects/specular_merge.glsl'];
    const listed = new Set([...CATALOGUE.map(({ path }) => path), ...draws]);
    expect([...dispatchedTemplates()].filter((path) => !listed.has(path))).toEqual([]);
  });
});
