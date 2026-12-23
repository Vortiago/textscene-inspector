import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { registerNodesHandler } from './nodeObject';
import { forgetReplayedProgram, replayHooksOf, replayPass, type TextureUnits } from './passReplay';

interface Drawn {
  /** The program's active attributes. */
  readonly attributes?: readonly string[];
  /** The pass's uniform setter. */
  readonly setValue?: (calls: string[], units: TextureUnits) => void;
  /** What a node update of the pass does beside its log. */
  readonly onNodes?: () => void;
}

/** What the node frame holds of the draw around a replay. */
const OUTER_DRAW = { object: 'object', material: 'material', camera: 'camera', scene: 'scene' };

/** A renderer that drew `mesh` once through a program of no attributes, logging each later call. */
function drawnOnce(mesh: THREE.Mesh, { attributes = [], setValue, onNodes }: Drawn = {}) {
  const calls: string[] = [];
  const glProgram = {} as WebGLProgram;
  const material = mesh.material as THREE.Material;
  const program = { program: glProgram };
  const uniform = {
    id: 'nodeUniform0',
    setValue: (_gl: unknown, value: unknown, units: TextureUnits) =>
      setValue ? setValue(calls, units) : calls.push(`set ${value}`),
  };
  const drawn = {
    currentProgram: program,
    uniforms: { nodeUniform0: { value: 2 } },
    uniformsList: [uniform],
    __version: material.version,
  };
  const context = {
    TRIANGLES: 4,
    TEXTURE0: 33984,
    TEXTURE_2D: 3553,
    ACTIVE_ATTRIBUTES: 35721,
    getProgramParameter: () => attributes.length,
    getActiveAttrib: (_program: unknown, index: number) => ({ name: attributes[index] }),
    drawArrays: () => calls.push('draw'),
  };
  const renderer = {
    properties: { has: () => true, get: (of: unknown) => (of === material ? drawn : stored(of)) },
    initTexture: (texture: THREE.Texture) => calls.push(`upload ${texture.name}`),
    getContext: () => context,
    state: {
      setMaterial: () => calls.push('state'),
      useProgram: (used: unknown) => calls.push(used === glProgram ? 'use' : 'forget'),
      bindTexture: (_target: number, texture: { name: string }, unit: number) =>
        calls.push(`bind ${texture.name} ${unit - context.TEXTURE0}`),
    },
    info: { render: { calls: 0, triangles: 0 } },
  } as unknown as THREE.WebGLRenderer;
  const nodeFrame: Record<string, unknown> = { ...OUTER_DRAW };
  registerNodesHandler(renderer, {
    programCache: new WeakMap([[material, new Map([[program, { updateNodes: new Set() }]])]]),
    nodeFrame,
    updateNodes: () => {
      calls.push('nodes');
      onNodes?.();
    },
  } as never);
  return { renderer, calls, drawn, nodeFrame };
}

/** A texture's storage, named for its texture, with its upload at version 0. */
const storage = new WeakMap<object, { __webglTexture: { name: string }; __version: number }>();
function stored(texture: unknown) {
  const named = texture as THREE.Texture;
  if (!storage.has(named)) storage.set(named, { __webglTexture: { name: named.name }, __version: 0 });
  return storage.get(named);
}

function texture(name: string, version: number): THREE.Texture {
  const made = new THREE.Texture();
  made.name = name;
  made.version = version;
  return made;
}

const CAMERA = new THREE.Camera();

const passMesh = () => new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());

describe('replayPass', () => {
  it("updates the pass's nodes, then sets its uniforms in its program and draws its triangle", () => {
    const mesh = passMesh();
    const { renderer, calls } = drawnOnce(mesh);
    expect(replayPass(renderer, mesh, CAMERA)).toBe(true);
    expect(calls).toEqual(['nodes', 'state', 'use', 'set 2', 'draw']);
  });

  it('gives the nodes the mesh and the camera of the pass, and the draw around it its own after them', () => {
    const mesh = passMesh();
    let inside: unknown;
    const { renderer, nodeFrame } = drawnOnce(mesh, { onNodes: () => (inside = { ...nodeFrame }) });
    replayPass(renderer, mesh, CAMERA);
    expect(inside).toEqual({ object: mesh, material: mesh.material, camera: CAMERA, scene: mesh });
    expect(nodeFrame).toEqual(OUTER_DRAW);
  });

  it('gives the draw around it its node frame back after a node update that throws (error path)', () => {
    const mesh = passMesh();
    const onNodes = () => {
      throw new Error('a node that fails');
    };
    const { renderer, nodeFrame } = drawnOnce(mesh, { onNodes });
    expect(() => replayPass(renderer, mesh, CAMERA)).toThrow('a node that fails');
    expect(nodeFrame).toEqual(OUTER_DRAW);
  });

  it('leaves a changed material to three, which builds its program again', () => {
    const mesh = passMesh();
    const { renderer, calls } = drawnOnce(mesh);
    (mesh.material as THREE.Material).needsUpdate = true;
    expect([replayPass(renderer, mesh, CAMERA), calls]).toEqual([false, []]);
  });

  it('draws nothing for a hidden material, as three draws none', () => {
    const mesh = passMesh();
    const { renderer, calls } = drawnOnce(mesh);
    (mesh.material as THREE.Material).visible = false;
    expect([replayPass(renderer, mesh, CAMERA), calls]).toEqual([false, []]);
  });

  it('leaves a material that its node update changed to three', () => {
    const mesh = passMesh();
    const onNodes = () => ((mesh.material as THREE.Material).needsUpdate = true);
    const { renderer, calls } = drawnOnce(mesh, { onNodes });
    expect([replayPass(renderer, mesh, CAMERA), calls]).toEqual([false, ['nodes']]);
  });

  it('leaves a program that reads an attribute to three', () => {
    const mesh = passMesh();
    const { renderer } = drawnOnce(mesh, { attributes: ['gl_VertexID', 'position'] });
    expect(replayPass(renderer, mesh, CAMERA)).toBe(false);
  });

  it('draws a program whose only attribute is a built-in, which ANGLE lists as active', () => {
    const mesh = passMesh();
    const { renderer } = drawnOnce(mesh, { attributes: ['gl_VertexID'] });
    expect(replayPass(renderer, mesh, CAMERA)).toBe(true);
  });

  it('uploads a changed texture before it binds any, so the upload through unit 0 clears none', () => {
    const mesh = passMesh();
    const { renderer, calls } = drawnOnce(mesh, {
      setValue: (_calls, units) => {
        units.setTexture2D(texture('scene', 0), units.allocateTextureUnit());
        units.setTexture2D(texture('lut', 1), units.allocateTextureUnit());
      },
    });
    replayPass(renderer, mesh, CAMERA);
    expect(calls.slice(3, 6)).toEqual(['upload lut', 'bind scene 0', 'bind lut 1']);
  });

  it("brackets the draw for a profiler that times draws, as it brackets three's", () => {
    const mesh = passMesh();
    const { renderer, calls } = drawnOnce(mesh);
    replayHooksOf(renderer).brackets = {
      beginDraw: () => calls.push('begin'),
      end: () => calls.push('end'),
    };
    replayPass(renderer, mesh, CAMERA);
    expect(calls).toEqual(['nodes', 'begin', 'state', 'use', 'set 2', 'draw', 'end']);
  });

  it('starts at unit zero after a sampler edit, including a frame with no textures', () => {
    const mesh = passMesh();
    const base = texture('frame', 0);
    const lut = texture('lookup', 1);
    let active = [base, lut];
    const { renderer, calls } = drawnOnce(mesh, {
      setValue: (_calls, units) => {
        for (const source of active) units.setTexture2D(source, units.allocateTextureUnit());
      },
    });
    replayPass(renderer, mesh, CAMERA);
    active = [];
    replayPass(renderer, mesh, CAMERA);
    base.version++;
    active = [base];
    replayPass(renderer, mesh, CAMERA);
    expect(calls.filter((v) => /^(bind|upload)/.test(v))).toEqual([
      'upload lookup',
      'bind frame 0',
      'bind lookup 1',
      'upload frame',
      'bind frame 0',
    ]);
  });

  it('drops partial bindings after a failed uniform update', () => {
    const mesh = passMesh();
    let failing = true;
    const { renderer, calls } = drawnOnce(mesh, {
      setValue: (_calls, units) => {
        units.setTexture2D(texture(failing ? 'aborted' : 'new', 0), units.allocateTextureUnit());
        if (failing) throw new Error('uniform failed');
      },
    });
    expect(() => replayPass(renderer, mesh, CAMERA)).toThrow('uniform failed');
    failing = false;
    expect(replayPass(renderer, mesh, CAMERA)).toBe(true);
    expect(calls.filter((v) => v.startsWith('bind'))).toEqual(['bind new 0']);
  });

  it("makes three's next draw upload its uniforms again after a replay, once", () => {
    const mesh = passMesh();
    const { renderer, calls } = drawnOnce(mesh);
    replayPass(renderer, mesh, CAMERA);
    forgetReplayedProgram(renderer);
    forgetReplayedProgram(renderer);
    expect(calls.filter((call) => call === 'forget')).toHaveLength(1);
  });
});
