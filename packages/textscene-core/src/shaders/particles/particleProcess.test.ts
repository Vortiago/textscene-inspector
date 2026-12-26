import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { ParticlesFrameLimit } from '../../godot/rendering/particlesFrameParams';
import { int } from '../../godot/variant/value/variant';
import { recordGodotFormat } from '../../resources/textures/sourceColorSpace';
import { texture3DPlaceholder } from '../../resources/textures/texture2DPlaceholder';
import { oneBackendBuilds } from '../generatedShader.testkit';
import { registerNodesHandler } from '../pipeline/nodeObject';
import * as compute from '../template/compute/drawCompute';
import type { ElementTarget } from '../template/compute/elementPasses';
import type { bindParameters, ParameterValue } from '../uniforms/transpiledUniform';
import { wordsOf } from '../uniforms/uniformNodes.testkit';
import { NO_EMISSIONS } from './particleEmissions';
import { ParticleProcess, particleRows, stepFlags } from './particleProcess';
import { disposeParticles, transpileParticles } from './transpileParticles';

function compilingRenderer(): THREE.WebGLRenderer {
  const renderer = {
    initRenderTarget() {},
    getRenderTarget: () => null,
    setRenderTarget() {},
    compileAsync: async () => {},
  } as unknown as THREE.WebGLRenderer;
  registerNodesHandler(renderer, { setObject() {} });
  return renderer;
}

it('restores omitted material parameters on the retained step and emission capture', async () => {
  const particles = transpileParticles(
    'shader_type particles; uniform sampler3D volume; uniform int bands = 7; ' +
      'void process(){ COLOR = texture(volume, vec3(0.125)) * float(bands); ' +
      'emit_subparticle(TRANSFORM, VELOCITY, COLOR, CUSTOM, FLAG_EMIT_COLOR); }',
    { roles: { isParent: true, isSubEmitter: false } }
  );
  const renderer = compilingRenderer();
  const keys = () =>
    [particles.draw, particles.emissionCapture!].map(({ mesh }) => mesh.material.customProgramCacheKey());
  const bindings = particles.parameters as ReturnType<typeof bindParameters>;
  const volume = bindings.get('volume')!;
  const bands = wordsOf(bindings.get('bands')!.value!);
  const image = () => volume.textureNodes![0]!.value.image;
  const white = image();
  const checker = texture3DPlaceholder();
  const gray = recordGodotFormat(new THREE.Data3DTexture(new Uint8Array([96]), 1, 1, 1), 'Lum8');
  gray.format = THREE.RedFormat;
  const emitter = (parameters: Record<string, ParameterValue>) =>
    new ParticleProcess(particles, 1, 1, {
      parameters,
      collisionTextures: { textures3D: [], heightfield: null },
      sourceEmissions: NO_EMISSIONS,
    });
  const absent = emitter({});
  const empty = emitter({ volume: checker, bands: int(3) });
  const implicit = new ParticleProcess(particles, 1, 1);
  const set = vi.spyOn(volume, 'set');
  try {
    await absent.compile(renderer);
    const initial = keys();
    await empty.compile(renderer);
    expect(image()).toBe(checker.image);
    expect(bands[0]).toBe(3);
    expect(set).toHaveBeenCalledOnce();
    set.mockClear();
    await empty.compile(renderer);
    expect(set).not.toHaveBeenCalled();
    await absent.compile(renderer);
    expect(image()).toBe(white);
    expect(bands[0]).toBe(7);
    const loaded = emitter({ volume: gray });
    try {
      await loaded.compile(renderer);
      expect(image()).toBe(gray.image);
      keys().forEach((key, index) => expect(key).not.toBe(initial[index]));
    } finally {
      loaded.dispose();
    }
    await absent.compile(renderer);
    expect(image()).toBe(white);
    expect(keys()).toEqual(initial);
    await empty.compile(renderer);
    await implicit.compile(renderer);
    expect(image()).toBe(checker.image);
    expect(bands[0]).toBe(3);
  } finally {
    set.mockRestore();
    for (const process of [absent, empty, implicit]) process.dispose();
    disposeParticles(particles);
  }
});

it.each(['draw', 'emissionCapture'] as const)(
  'keys the retained %s by the format at each vector field slot across emitters',
  async (pass) => {
    const particles = transpileParticles(
      'shader_type particles; void process(){ COLOR = vec4(0.5 + 0.5 * ATTRACTOR_FORCE, 1.0); ' +
        'emit_subparticle(TRANSFORM, VELOCITY, COLOR, CUSTOM, FLAG_EMIT_COLOR); }',
      { roles: { isParent: true, isSubEmitter: false } }
    );
    const { mesh, textures } = particles[pass]!;
    const { material } = mesh;
    const build = oneBackendBuilds();
    const renderer = compilingRenderer();
    const last = ParticlesFrameLimit.MAX_3D_TEXTURES - 1;
    const red = new THREE.Data3DTexture(new Uint8Array([96]), 1, 1, 1);
    red.format = THREE.RedFormat;
    const gray = recordGodotFormat(red.clone(), 'Lum8');
    const rgba = new THREE.Data3DTexture(new Uint8Array([255, 0, 255, 255]), 1, 1, 1);
    const processes: ParticleProcess[] = [];
    function emitter(first: THREE.Texture, end: THREE.Texture) {
      const textures3D = Array<THREE.Texture | null>(last + 1).fill(null);
      textures3D[0] = first;
      textures3D[last] = end;
      const process = new ParticleProcess(particles, 1, 1, {
        parameters: {},
        collisionTextures: { textures3D, heightfield: null },
        sourceEmissions: NO_EMISSIONS,
      });
      processes.push(process);
      return process;
    }
    const copy = material.clone();
    const before = material.version;
    const copied = copy.version;
    const check = async (process: ParticleProcess, changes: number) => {
      await process.compile(renderer);
      expect(material.version).toBe(before + changes);
      expect(copy.version).toBe(copied + changes);
      return material.customProgramCacheKey();
    };
    const opaque = /vec4\( (node(?:Var|Const)\d+), \1, \1, 1\.0 \)/;
    try {
      const waiting = new ParticleProcess(particles, 1, 1);
      processes.push(waiting);
      const plain = emitter(rgba, rgba);
      const first = emitter(gray, rgba);
      const end = emitter(rgba, gray);
      const plainKey = await check(waiting, 0);
      const plainShader = build(material).vertex;
      const initialCopyKey = copy.customProgramCacheKey();
      expect(plainShader).toContain('sampler3D');
      expect(plainShader).not.toMatch(opaque);
      const firstKey = await check(first, 1);
      expect(firstKey).not.toBe(plainKey);
      expect(copy.customProgramCacheKey()).not.toBe(initialCopyKey);
      expect(build(material).vertex).toMatch(opaque);
      expect(await check(emitter(gray.clone(), rgba.clone()), 1)).toBe(firstKey);
      const lastKey = await check(end, 2);
      expect(lastKey).not.toBe(firstKey);
      expect(lastKey).not.toBe(plainKey);
      expect(textures.get('sdf_vec_textures[0]')!.value).toBe(rgba);
      expect(textures.get(`sdf_vec_textures[${last}]`)!.value).toBe(gray);
      expect(build(material).vertex).toMatch(opaque);
      expect(await check(emitter(rgba, red), 3)).not.toBe(lastKey);
      expect(await check(plain, 4)).toBe(plainKey);
      expect(build(material).vertex).toEqual(plainShader);
      expect(await check(first, 5)).toBe(firstKey);
      copy.dispose();
      await waiting.compile(renderer);
      expect(material.version).toBe(before + 6);
      expect(material.customProgramCacheKey()).toBe(plainKey);
      expect(copy.version).toBe(copied + 5);
      const signed = new THREE.Data3DTexture(new Int32Array(4), 1, 1, 1);
      signed.format = THREE.RGBAIntegerFormat;
      signed.type = THREE.IntType;
      const unsigned = new THREE.Data3DTexture(new Uint32Array(4), 1, 1, 1);
      unsigned.format = THREE.RGBAIntegerFormat;
      unsigned.type = THREE.UnsignedIntType;
      await emitter(signed, rgba).compile(renderer);
      const signedKey = material.customProgramCacheKey();
      const signedVersion = material.version;
      await emitter(unsigned, rgba).compile(renderer);
      expect(material.customProgramCacheKey()).not.toBe(signedKey);
      expect(material.version).toBe(signedVersion + 1);
      expect(copy.version).toBe(copied + 5);
      signed.dispose();
      unsigned.dispose();
    } finally {
      processes.forEach((process) => process.dispose());
      disposeParticles(particles);
    }
  }
);

it('initialises the source and destination before compiling either retained particle pass', async () => {
  const particles = transpileParticles(
    'shader_type particles; void process(){ emit_subparticle(TRANSFORM, VELOCITY, COLOR, CUSTOM, FLAG_EMIT_COLOR); }',
    { roles: { isParent: true, isSubEmitter: false } }
  );
  const process = new ParticleProcess(particles, 1, 1);
  const ready = new Set<THREE.Texture>();
  const renderer = {
    initRenderTarget: (target: THREE.WebGLRenderTarget) => ready.add(target.texture),
  } as unknown as THREE.WebGLRenderer;
  const step = vi.spyOn(particles, 'bindRows');
  const capture = vi.spyOn(particles, 'bindCaptureRows');
  const compile = vi.spyOn(compute, 'compilePassMesh').mockImplementation(async (_gl, mesh, target) => {
    const bind = mesh === particles.draw.mesh ? step : capture;
    const rows = bind.mock.calls.at(-1)![0];
    expect(rows).not.toBe(target.texture);
    expect(ready.has(rows)).toBe(true);
    expect(ready.has(target.texture)).toBe(true);
  });
  try {
    await process.compile(renderer);
    expect(compile).toHaveBeenCalledTimes(2);
  } finally {
    compile.mockRestore();
    process.dispose();
    disposeParticles(particles);
  }
});

it('hands taken emissions to the emission capture too, for an emitter that is also a parent', async () => {
  const particles = transpileParticles(
    'shader_type particles; void process(){ emit_subparticle(TRANSFORM, VELOCITY, COLOR, CUSTOM, FLAG_EMIT_COLOR); }',
    { roles: { isParent: true, isSubEmitter: true } }
  );
  const process = new ParticleProcess(particles, 1, 1);
  const compile = vi.spyOn(compute, 'compilePassMesh').mockResolvedValue(undefined);
  const write = vi.spyOn(particles.emissionCapture!.buffers.get('src_particles')!, 'write');
  try {
    await process.compile(compilingRenderer());
    process.takeEmissions({ words: new Uint32Array([9]), count: 1 });
    expect(write.mock.calls.at(-1)![0]).toEqual(Uint32Array.from([1, 0, 0, 0, 9]));
  } finally {
    write.mockRestore();
    compile.mockRestore();
    process.dispose();
    disposeParticles(particles);
  }
});

const element = (firstTexel: number): ElementTarget => ({
  kind: 'element',
  buffer: 'particles',
  texels: 7,
  firstTexel,
});

describe('particleRows', () => {
  it('holds every texel of every particle in rows of 1,024 texels', () => {
    expect(particleRows(element(0), 4096)).toBe(28);
  });

  it('starts the particles after the texels other buffers hold', () => {
    expect(particleRows(element(1), 4096)).toBe(29);
  });

  it('keeps one row for no particle (edge case)', () => {
    expect(particleRows(element(0), 0)).toBe(1);
  });
});

describe('stepFlags', () => {
  it('takes the emissions only in the step that clears, where every particle is inactive', () => {
    const steps = [0, 1, 2].map((frame) => stepFlags(frame, true));
    expect(steps).toEqual([
      { clear: true, sub_emitter_mode: true },
      { clear: false, sub_emitter_mode: false },
      { clear: false, sub_emitter_mode: false },
    ]);
  });

  it('clears the first step of an emitter that takes no emissions', () => {
    expect(stepFlags(0, false)).toEqual({ clear: true, sub_emitter_mode: false });
  });
});

describe('ParticleProcess.read', () => {
  it('gives the same words each read, which the next read writes over', () => {
    const particles = transpileParticles('shader_type particles; void process(){}');
    const process = new ParticleProcess(particles, 2, 1);
    let fill = 1;
    const renderer = {
      readRenderTargetPixels: (...args: unknown[]) => (args[5] as Uint32Array).fill(fill++),
    } as unknown as THREE.WebGLRenderer;
    try {
      const first = process.read(renderer);
      const second = process.read(renderer);

      expect(second).toBe(first);
      expect(second[0]).toBe(2);
    } finally {
      process.dispose();
      disposeParticles(particles);
    }
  });
});
