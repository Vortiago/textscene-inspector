import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { WebGLNodesHandler } from 'three/addons/tsl/WebGLNodesHandler.js';
import { float } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { TranslatorFault } from './fault/translatorFault';
import { builtProgram } from './generatedShader.testkit';
import { installNodesHandler } from './nodesHandler';
import { cpuOnlyRenderer } from '../r3f/frameProfile/frameProfile.testkit.js';
import { RenderResources } from '../r3f/frameProfile/resources/renderResources.js';
import { specialiseSpatial } from './spatial/spatialBindings';
import { EVERY_FEATURE, litSpatial } from './spatial/textureUnitFit.testkit';
import { HARNESS_UNITS, MIN_SAMPLERS, unitsOf } from './template/programLimits.testkit';
import { transpileSpatial, type TranspiledSpatial } from './spatial/transpileSpatial';
import { BoundNodeMaterial } from './uniforms/boundMaterial';
import { UniformBlockNode } from './uniforms/uniformBlock';
import { drawnRepeatOf, RepeatedDraw } from './pipeline/repeats/repeatedDraw';

/** A renderer that records each handler it is given: the install needs no GL context. */
function recordingRenderer(onShaderError: unknown = null, maxTextures = MIN_SAMPLERS) {
  const setNodesHandler = vi.fn();
  const programs = new Map<object, { currentProgram: { program: object } }>();
  const renderer = {
    render: vi.fn(),
    setNodesHandler,
    debug: { onShaderError, diagnostics: { keywords: false } },
    properties: {
      has: (material: object) => programs.has(material),
      get: (material: object) => programs.get(material),
    },
    info: { programs: [] as { program: object; name: string; type: string }[], render: { frame: 0 } },
    capabilities: { maxTextures },
  };
  return { renderer: renderer as unknown as THREE.WebGLRenderer, setNodesHandler, programs };
}

/** A context whose program gives a link log and whose shaders compile with no log. */
const LINKING_CONTEXT = {
  VALIDATE_STATUS: 0x8b83,
  COMPILE_STATUS: 0x8b81,
  getError: () => 0,
  getProgramParameter: () => false,
  getProgramInfoLog: () => 'Could not pack varying',
  getShaderParameter: () => true,
  getShaderInfoLog: () => '',
} as unknown as WebGL2RenderingContext;

/** `renderer` building a program for `material` that the GPU refuses, as three reports it. */
function refuseProgram(
  { renderer, programs }: ReturnType<typeof recordingRenderer>,
  material: THREE.Material
): void {
  const program = {} as WebGLProgram;
  programs.set(material, { currentProgram: { program } });
  renderer.info.programs!.push({ program, name: material.name, type: material.type } as never);
  const { onShaderError } = renderer.debug as unknown as { onShaderError: (...args: unknown[]) => void };
  onShaderError(LINKING_CONTEXT, program, {}, {});
}

/** A transpiled material whose faults land in `faults`. */
function faultRecordingMaterial(faults: TranslatorFault[]): BoundNodeMaterial {
  const material = new BoundNodeMaterial({
    parameters: [],
    source: { text: '', file: 'res://bands.gdshader' },
  });
  material.onTranslatorFault = (fault) => faults.push(fault);
  return material;
}

/** The hook three's types leave out of the handler. */
type OutputHook = { getOutputCallback: (outputNode: Node) => Node };

describe('installNodesHandler', () => {
  it('counts builds when profiling starts after installation and stops when the session ends', () => {
    const recording = recordingRenderer();
    const renderer = Object.assign(cpuOnlyRenderer(), recording.renderer);
    installNodesHandler(renderer, 'linear');
    const handler = recording.setNodesHandler.mock.calls[0]![0] as WebGLNodesHandler;
    handler.setRenderer(renderer);
    const material = new BoundNodeMaterial();
    material.codeKey = { pass: 'colour', source: 'white', textures: () => [] };
    material.fragmentNode = float(1) as unknown as Node;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), material);
    const build = () => {
      handler.renderStart(new THREE.Scene(), new THREE.PerspectiveCamera());
      handler.setObject(mesh, material);
      handler.build(material, mesh, {} as Parameters<WebGLNodesHandler['build']>[2]);
      handler.renderEnd();
    };
    build();
    const session = new RenderResources(renderer, performance.now.bind(performance));
    build();
    session.stop();
    build();
    expect(session.snapshot().nodeBuilds).toMatchObject([{ pass: 'colour', materials: 1, builds: 1 }]);
    material.dispose();
    mesh.geometry.dispose();
  });

  it('preserves shared particle buffers when building a program adds no attributes', async () => {
    const { renderer, setNodesHandler } = recordingRenderer();
    installNodesHandler(renderer);
    const handler = setNodesHandler.mock.calls[0]![0];
    const geometry = new THREE.InstancedBufferGeometry();
    const dispose = vi.spyOn(geometry, 'dispose');
    const shared = new THREE.Float32BufferAttribute([0, 0, 0], 3);
    geometry.setAttribute('position', shared);
    handler.updateGeometryAttributes({ bufferAttributes: [] }, geometry);
    await Promise.resolve();
    expect(dispose).not.toHaveBeenCalled();
    expect(geometry.getAttribute('position')).toBe(shared);

    const attribute = new THREE.InstancedBufferAttribute(new Float32Array(4), 4);
    handler.updateGeometryAttributes(
      { bufferAttributes: [{ name: 'custom', node: { attribute } }] },
      geometry
    );
    await Promise.resolve();
    expect(geometry.getAttribute('custom')).toBe(attribute);
    expect(dispose).toHaveBeenCalledOnce();
  });

  it('gives a renderer one handler', () => {
    const { renderer, setNodesHandler } = recordingRenderer();

    installNodesHandler(renderer, 'linear');

    expect(setNodesHandler).toHaveBeenCalledTimes(1);
  });

  it('changes nothing on a second call for the same renderer', () => {
    const { renderer, setNodesHandler } = recordingRenderer();

    installNodesHandler(renderer, 'linear');
    installNodesHandler(renderer);

    expect(setNodesHandler).toHaveBeenCalledTimes(1);
  });

  it('gives each renderer its own handler', () => {
    const first = recordingRenderer();
    const second = recordingRenderer();

    installNodesHandler(first.renderer, 'linear');
    installNodesHandler(second.renderer, 'linear');

    expect(second.setNodesHandler).toHaveBeenCalledTimes(1);
    expect(second.setNodesHandler.mock.calls[0]![0]).not.toBe(first.setNodesHandler.mock.calls[0]![0]);
  });

  it('writes a linear output unchanged', () => {
    const { renderer, setNodesHandler } = recordingRenderer();
    installNodesHandler(renderer, 'linear');
    const handler = setNodesHandler.mock.calls[0]![0] as OutputHook;
    const output = float(0.5);

    expect(handler.getOutputCallback(output)).toBe(output);
  });

  it("keeps the handler's own tone mapping and colour space by default", () => {
    const { renderer, setNodesHandler } = recordingRenderer();
    installNodesHandler(renderer);
    const handler = setNodesHandler.mock.calls[0]![0] as OutputHook & { renderer: unknown };
    // The renderer the handler's own callback reads, which `setRenderer` sets on a live renderer.
    handler.renderer = { toneMapping: THREE.ACESFilmicToneMapping, outputColorSpace: THREE.SRGBColorSpace };
    const output = float(0.5);

    expect(handler.getOutputCallback(output)).not.toBe(output);
  });

  it("hands a refused program of a transpiled material to the material's hook", () => {
    const recording = recordingRenderer();
    installNodesHandler(recording.renderer);
    const faults: TranslatorFault[] = [];

    refuseProgram(recording, faultRecordingMaterial(faults));

    expect(faults.map((fault) => [fault.source.file, fault.log])).toEqual([
      ['res://bands.gdshader', 'program: Could not pack varying'],
    ]);
  });

  it('hands a refused program to the hook the caller set before', () => {
    const previous = vi.fn();
    const recording = recordingRenderer(previous);
    installNodesHandler(recording.renderer);

    refuseProgram(recording, new THREE.MeshBasicMaterial());

    expect(previous).toHaveBeenCalledTimes(1);
  });

  it('still hands a fault to its material when the caller sets a hook after the install', () => {
    const recording = recordingRenderer();
    installNodesHandler(recording.renderer);
    const callerHook = vi.fn();
    recording.renderer.debug.onShaderError = callerHook;
    const faults: TranslatorFault[] = [];

    refuseProgram(recording, faultRecordingMaterial(faults));

    expect([faults.length, callerHook.mock.calls.length]).toEqual([1, 1]);
  });

  it('calls a caller hook that calls the hook it replaced once', () => {
    const recording = recordingRenderer();
    installNodesHandler(recording.renderer);
    const replaced = recording.renderer.debug.onShaderError!;
    const callerHook = vi.fn((...args: Parameters<typeof replaced>) => replaced(...args));
    recording.renderer.debug.onShaderError = callerHook;

    refuseProgram(recording, new THREE.MeshBasicMaterial());

    expect(callerHook).toHaveBeenCalledTimes(1);
  });

  it("gives three's own report for another material when the caller set no hook", () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const recording = recordingRenderer();
    installNodesHandler(recording.renderer);

    refuseProgram(recording, new THREE.MeshBasicMaterial());

    expect(error).toHaveBeenCalledWith(expect.stringContaining('Material Type: MeshBasicMaterial'));
    error.mockRestore();
  });

  it('gives no fault to a disposed material', () => {
    const recording = recordingRenderer();
    installNodesHandler(recording.renderer);
    const faults: TranslatorFault[] = [];
    const material = faultRecordingMaterial(faults);
    material.dispose();
    vi.spyOn(console, 'error').mockImplementation(() => {});

    refuseProgram(recording, material);

    expect(faults).toEqual([]);
    vi.restoreAllMocks();
  });
});

/** The handler parts three reads to key a program: the frame of the draw and the renderer. */
type KeyedHandler = {
  renderStack: { sceneContext: { getCacheKey(): string } }[];
  renderer: { getCacheKey(): string };
  setObject(object: THREE.Object3D, material: THREE.Material): void;
};

/** The program key of `material` drawn on a mesh of `geometry`, as three computes it in a frame. */
function programKeyOn(geometry: THREE.BufferGeometry, material: BoundNodeMaterial): string {
  const recording = recordingRenderer();
  installNodesHandler(recording.renderer);
  const handler = recording.setNodesHandler.mock.calls[0]![0] as KeyedHandler;
  handler.renderStack.push({ sceneContext: { getCacheKey: () => 'scene' } });
  handler.renderer = { getCacheKey: () => 'renderer' };
  handler.setObject(new THREE.Mesh(geometry, material), material);
  return material.customProgramCacheKey();
}

describe('the program key of the installed handler', () => {
  const materialOfOneCode = () => {
    const material = new BoundNodeMaterial();
    material.codeKey = { source: 'one text', textures: () => [] };
    return material;
  };

  it('differs for a geometry with another attribute, as a missing attribute reads a constant', () => {
    const plain = new THREE.BoxGeometry();
    const coloured = new THREE.BoxGeometry();
    coloured.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(72 * 4), 4));
    expect(programKeyOn(plain, materialOfOneCode())).not.toBe(programKeyOn(coloured, materialOfOneCode()));
  });

  it('is one key for two geometries of the same attributes', () => {
    expect(programKeyOn(new THREE.BoxGeometry(), materialOfOneCode())).toBe(
      programKeyOn(new THREE.SphereGeometry(), materialOfOneCode())
    );
  });

  it('hands the material the draw it keys, so the first program folds that draw, not an earlier one', () => {
    const material = materialOfOneCode();
    const keyed: (THREE.Object3D | null)[] = [];
    material.onBeforeProgram = (frame) => keyed.push(frame?.object ?? null);
    programKeyOn(new THREE.BoxGeometry(), material);
    expect(keyed).toEqual([expect.any(THREE.Mesh)]);
  });
});

/** The handler's hooks around a new program, as three's renderer calls them. */
interface ProgramHooks {
  collectUniformsGroups(builder: unknown): { name: string }[];
  updateShaderParameters(builder: unknown, parameters: { uniforms: Record<string, unknown> }): void;
  onUpdateProgram(material: object, program: object, properties: object): void;
}

/** A build whose fragment stage reads `blocks` as buffers, each named for its place. */
function builderOf(blocks: readonly object[]) {
  const fragment = blocks.map((node) => ({ type: 'buffer', node }));
  return {
    uniformGroups: {},
    uniforms: { vertex: [], fragment },
    updateNodes: [],
    getUniformBufferName: (uniform: { node: object }) => `NodeBuffer_object_${blocks.indexOf(uniform.node)}`,
  };
}

describe('the uniform blocks a UniformBlockNode binds', () => {
  function handlerOf(): ProgramHooks {
    const { renderer, setNodesHandler } = recordingRenderer();
    installNodesHandler(renderer);
    return setNodesHandler.mock.calls[0]![0] as ProgramHooks;
  }

  it("leaves the node's block out of three's blocks, and keeps the others", () => {
    const handler = handlerOf();
    const builder = builderOf([new UniformBlockNode(1), {}]);

    expect(handler.collectUniformsGroups(builder).map((group) => group.name)).toEqual([
      'NodeBuffer_object_1',
    ]);
  });

  it("gives three no loose uniform for the node, whose block's members it would set one by one", () => {
    const handler = handlerOf();
    const node = new UniformBlockNode(16, 8);
    const builder = {
      ...builderOf([node]),
      uniforms: {
        vertex: [],
        fragment: [
          { type: 'buffer', node, name: 'nodeUniform0' },
          { name: 'other', node: {} },
        ],
      },
      vertexShader: '',
      fragmentShader: '',
      bufferAttributes: [],
    };
    const parameters = { uniforms: {} as Record<string, unknown> };

    handler.updateShaderParameters(builder, parameters);

    expect(['nodeUniform0' in parameters.uniforms, 'other' in parameters.uniforms]).toEqual([false, true]);
  });

  it("names the node's block in the program three builds", () => {
    const handler = handlerOf();
    const node = new UniformBlockNode(1);
    const program = { program: {}, getUniforms: () => ({ seq: [] }) };

    handler.onUpdateProgram({ _latestBuilder: builderOf([{}, node]) }, program, { uniforms: {} });

    expect(node.namesIn.get(program.program)).toEqual(['NodeBuffer_object_1']);
  });

  it('binds each block of a draw once every node of the draw has updated', () => {
    const { renderer, setNodesHandler, programs } = recordingRenderer();
    const material = {};
    programs.set(material, { currentProgram: { program: {} } });
    Object.assign(renderer, { getContext: () => ({ canvas: new EventTarget(), getParameter: () => 24 }) });
    installNodesHandler(renderer);
    const handler = setNodesHandler.mock.calls[0]![0] as {
      updateNodes(nodes: Set<object>): void;
      nodeFrame: object;
    };
    Object.assign(handler.nodeFrame, { material });
    const order: string[] = [];
    const block = new UniformBlockNode(1);
    block.bindToProgram = () => void order.push('bind');
    block.beforeDraw = () => void order.push('block update');
    const writer = {
      getUpdateType: () => 'object',
      updateReference: () => writer,
      update: () => void order.push('writer update'),
    };

    handler.updateNodes(new Set([block, writer]));

    expect(order).toEqual(['block update', 'writer update', 'bind']);
  });
});

describe('a render inside a draw', () => {
  it('leaves three no lights of a render that throws (error path)', () => {
    const { renderer, setNodesHandler } = recordingRenderer();
    vi.mocked(renderer.render).mockImplementation(() => {
      beginRender();
      throw new Error('a render that fails');
    });
    installNodesHandler(renderer);
    const handler = setNodesHandler.mock.calls[0]![0] as WebGLNodesHandler;
    const lightsOfRenders: unknown[] = [];
    const finishRender = () => lightsOfRenders.pop();
    Object.assign(handler, { renderer: { lighting: { finishRender } } });
    /** What `renderStart` keeps of a render until its `renderEnd` (r187 `WebGLNodesHandler.js:417-441`). */
    const beginRender = () => {
      lightsOfRenders.push([]);
      const { renderStack } = handler as unknown as { renderStack: unknown[] };
      renderStack.push({ sceneContext: { scene: new THREE.Scene() }, camera: new THREE.Camera() });
    };
    beginRender();
    expect(() => renderer.render(new THREE.Scene(), new THREE.Camera())).toThrow('a render that fails');
    expect(lightsOfRenders).toHaveLength(1);
  });
});

/** A uniform of a build, of the type three's builder reads to declare it. */
type BuiltUniform = { readonly type: string };

const samplers = (count: number): BuiltUniform[] =>
  Array.from({ length: count }, () => ({ type: 'texture' }));

/** Makes each build three runs declare the next uniforms of `builds` in its fragment stage. */
function buildsDeclaring(...builds: BuiltUniform[][]) {
  return buildsDeclaringStages(...builds.map((fragment) => ({ vertex: [], fragment })));
}

/** Makes each build three runs declare the next uniforms of `builds` in each stage. */
function buildsDeclaringStages(...builds: { vertex: BuiltUniform[]; fragment: BuiltUniform[] }[]) {
  return vi.spyOn(WebGLNodesHandler.prototype, 'build').mockImplementation((material) => {
    const uniforms = builds.shift() ?? { vertex: [], fragment: [] };
    Object.assign(material, { _latestBuilder: { uniforms } });
  });
}

/** Builds a program for `material` with the handler a renderer of `maxTextures` units installs. */
function buildOnDevice(material: THREE.Material, maxTextures = MIN_SAMPLERS): void {
  const recording = recordingRenderer(null, maxTextures);
  installNodesHandler(recording.renderer);
  const handler = recording.setNodesHandler.mock.calls[0]![0] as WebGLNodesHandler;
  handler.build(material, new THREE.Mesh(), {} as Parameters<WebGLNodesHandler['build']>[2]);
}

/** A transpiled material that builds its program again `rebuilds` times for a program past the units. */
function materialRebuilding(rebuilds: number): BoundNodeMaterial {
  const material = new BoundNodeMaterial();
  material.onOverTextureUnits = vi.fn((_samplers, _limit, rebuild) => {
    for (let built = 0; built < rebuilds; built++) rebuild();
    return true;
  });
  return material;
}

/** The samplers and the units the nodes handler handed `material`, without the rebuild. */
const countsHandedTo = (material: BoundNodeMaterial) =>
  vi.mocked(material.onOverTextureUnits!).mock.calls.map(([samplers, limit]) => [samplers, limit]);

/** A spatial shader that reads one sampler in its vertex and its fragment stage. */
const SAMPLED_IN_BOTH_STAGES = `shader_type spatial;
uniform sampler2D height;
void vertex() { VERTEX.y += texture(height, UV).r; }
void fragment() { ALBEDO = texture(height, UV).rgb; }`;

/** The units that the nodes handler hands `spatial` under every feature, on a 16-unit device. */
function unitsHandedFor(spatial: TranspiledSpatial): number {
  specialiseSpatial(spatial, EVERY_FEATURE);
  spatial.material.onOverTextureUnits = vi.fn(() => true);
  vi.spyOn(WebGLNodesHandler.prototype, 'build').mockImplementation((built) => {
    Object.assign(built, { _latestBuilder: builtProgram(built) });
  });
  buildOnDevice(spatial.material);
  return vi.mocked(spatial.material.onOverTextureUnits).mock.calls[0]![0];
}

/** The units the program of `spatial` takes when it links, from its GLSL. */
function unitsLinkedFor(spatial: TranspiledSpatial): number {
  const builder = builtProgram(spatial.material);
  return unitsOf(builder.vertexShader ?? '', builder.fragmentShader ?? '');
}

describe('a program past the texture units of the device', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds again each time the material asks', () => {
    const builds = buildsDeclaring(samplers(19), samplers(17), samplers(16));

    buildOnDevice(materialRebuilding(2));

    expect(builds).toHaveBeenCalledTimes(3);
  });

  it("hands the material the samplers of the build and the device's units", () => {
    buildsDeclaring(samplers(HARNESS_UNITS + 2), samplers(HARNESS_UNITS));
    const material = materialRebuilding(1);

    buildOnDevice(material, HARNESS_UNITS);

    expect(countsHandedTo(material)).toEqual([[HARNESS_UNITS + 2, HARNESS_UNITS]]);
  });

  it('counts the samplers of each program it builds again', () => {
    buildsDeclaring(samplers(19), samplers(17), samplers(16));
    const counted: number[] = [];
    const material = new BoundNodeMaterial();
    material.onOverTextureUnits = (_samplers, _limit, rebuild) => {
      counted.push(rebuild(), rebuild());
      return true;
    };

    buildOnDevice(material);

    expect(counted).toEqual([17, 16]);
  });

  it('keeps the build of a material that asks for none again', () => {
    const builds = buildsDeclaring(samplers(18), samplers(16));

    buildOnDevice(materialRebuilding(0));

    expect(builds).toHaveBeenCalledTimes(1);
  });

  it('asks nothing of a material whose program fits', () => {
    buildsDeclaring(samplers(MIN_SAMPLERS));
    const material = materialRebuilding(1);

    buildOnDevice(material);

    expect(material.onOverTextureUnits).not.toHaveBeenCalled();
  });

  it('counts a sampler of the vertex stage, which takes a unit of its own', () => {
    buildsDeclaringStages({ vertex: samplers(1), fragment: samplers(MIN_SAMPLERS) });
    const material = materialRebuilding(0);

    buildOnDevice(material);

    expect(countsHandedTo(material)).toEqual([[MIN_SAMPLERS + 1, MIN_SAMPLERS]]);
  });

  it('counts each kind of sampler three declares, and no other uniform', () => {
    const kinds = ['texture', 'texture3D', 'cubeTexture', 'cubeDepthTexture', 'vec4', 'buffer'];
    buildsDeclaring([...samplers(14), ...kinds.map((type) => ({ type }))]);
    const material = materialRebuilding(0);

    buildOnDevice(material);

    expect(countsHandedTo(material)).toEqual([[18, MIN_SAMPLERS]]);
  });

  it('counts the units that the GLSL of a transpiled lit program takes', () => {
    const spatial = litSpatial();

    expect(unitsHandedFor(spatial)).toEqual(unitsLinkedFor(spatial));
  });

  it('counts a sampler that both stages read as one unit, as the link makes it one uniform', () => {
    const spatial = transpileSpatial(SAMPLED_IN_BOTH_STAGES);

    expect(unitsHandedFor(spatial)).toEqual(unitsLinkedFor(spatial));
  });

  it('builds a transpiled material with nothing to drop once (edge case)', () => {
    const builds = buildsDeclaring(samplers(18));

    buildOnDevice(new BoundNodeMaterial());

    expect(builds).toHaveBeenCalledTimes(1);
  });

  it('builds a material that is not transpiled once (edge case)', () => {
    const builds = buildsDeclaring(samplers(18));

    buildOnDevice(new THREE.MeshBasicMaterial());

    expect(builds).toHaveBeenCalledTimes(1);
  });
});

/** The parts of the handler a draw's node update goes through. */
interface NodeUpdateHook {
  onBeforeRenderCallback: (this: THREE.Material, ...args: unknown[]) => void;
  programCache: Map<THREE.Material, Map<object, { updateNodes: unknown[] }>>;
  updateNodes: () => void;
}

describe('a node update that draws', () => {
  it("keeps the outer draw's run under way through its node update, and ends it after", () => {
    const { renderer, setNodesHandler, programs } = recordingRenderer();
    installNodesHandler(renderer);
    const handler = setNodesHandler.mock.calls[0]![0] as NodeUpdateHook;
    const material = new THREE.MeshBasicMaterial();
    const currentProgram = { program: {} };
    programs.set(material, { currentProgram });
    handler.programCache.set(material, new Map([[currentProgram, { updateNodes: [] }]]));
    const run = new RepeatedDraw(new THREE.BoxGeometry());
    const first = new THREE.Object3D();
    run.start(first, 0);
    run.add(new THREE.Object3D());
    let isNested = false;
    let seenAfterNested: readonly THREE.Object3D[] | null = null;
    handler.updateNodes = () => {
      if (isNested) return;
      isNested = true;
      handler.onBeforeRenderCallback.call(
        material,
        renderer,
        null,
        null,
        new THREE.BoxGeometry(),
        first,
        null
      );
      seenAfterNested = drawnRepeatOf(first);
    };

    handler.onBeforeRenderCallback.call(material, renderer, null, null, run.geometry, first, null);

    expect([seenAfterNested, drawnRepeatOf(first)]).toEqual([run.members, null]);
  });
});
