import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useThree } from '@react-three/fiber';
import { describe, expect, it } from 'vitest';
import { keepProgramsCompiled, useKeptProgramsRef } from './keptPrograms';

interface FakeProgram {
  usedTimes: number;
}

/** Gives `renderer` material properties that hold `program`, counted and freed on dispose as three does. */
function compileOn(renderer: THREE.WebGLRenderer, program: FakeProgram) {
  const properties = new WeakMap<object, { programs?: Map<string, FakeProgram> }>();
  const propertiesOf = (material: object) => {
    if (!properties.has(material)) properties.set(material, {});
    return properties.get(material)!;
  };
  Object.assign(renderer, { properties: { get: propertiesOf } });
  return (material: THREE.Material) => {
    propertiesOf(material).programs = new Map([['basic', program]]);
    program.usedTimes++;
    material.addEventListener('dispose', () => {
      program.usedTimes--;
      delete propertiesOf(material).programs;
    });
  };
}

const newRenderer = () => ({}) as THREE.WebGLRenderer;

describe('keepProgramsCompiled', () => {
  it('leaves a program in use after its last material is disposed', () => {
    const program = { usedTimes: 0 };
    const renderer = newRenderer();
    const compile = compileOn(renderer, program);
    const material = new THREE.MeshBasicMaterial();

    keepProgramsCompiled(renderer, material);
    compile(material);
    material.dispose();

    expect(program.usedTimes).toBe(1);
  });

  it('holds a program once, however many kept materials compile it', () => {
    const program = { usedTimes: 0 };
    const renderer = newRenderer();
    const compile = compileOn(renderer, program);
    const materials = [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()];

    for (const material of materials) {
      keepProgramsCompiled(renderer, material);
      keepProgramsCompiled(renderer, material);
      compile(material);
    }
    materials.forEach((material) => material.dispose());

    expect(program.usedTimes).toBe(1);
  });

  it('keeps nothing when asked after the first draw, as three frees the programs first', () => {
    const program = { usedTimes: 0 };
    const renderer = newRenderer();
    const compile = compileOn(renderer, program);
    const material = new THREE.MeshBasicMaterial();

    compile(material);
    keepProgramsCompiled(renderer, material);
    material.dispose();

    expect(program.usedTimes).toBe(0);
  });

  it('keeps nothing for a material disposed before its first draw', () => {
    const renderer = newRenderer();
    compileOn(renderer, { usedTimes: 0 });
    const material = new THREE.MeshBasicMaterial();
    keepProgramsCompiled(renderer, material);

    expect(() => material.dispose()).not.toThrow();
  });
});

describe('useKeptProgramsRef', () => {
  /** The ref the hook answers in a mounted view, and that view's renderer. */
  async function mountedRef() {
    const mounted: { keep?: (material: THREE.Material | null) => void; gl?: THREE.WebGLRenderer } = {};
    function Kept() {
      mounted.keep = useKeptProgramsRef();
      mounted.gl = useThree((state) => state.gl);
      return null;
    }
    await ReactThreeTestRenderer.create(<Kept />);
    return { keep: mounted.keep!, gl: mounted.gl! };
  }

  it("keeps the programs of the material it refs on the view's renderer", async () => {
    const { keep, gl } = await mountedRef();
    const program = { usedTimes: 0 };
    const compile = compileOn(gl, program);
    const material = new THREE.MeshBasicMaterial();

    keep(material);
    compile(material);
    material.dispose();

    expect(program.usedTimes).toBe(1);
  });

  it('ignores the null a ref receives as its element leaves', async () => {
    const { keep } = await mountedRef();

    expect(() => keep(null)).not.toThrow();
  });
});
