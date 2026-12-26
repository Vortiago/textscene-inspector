import { describe, expect, it } from 'vitest';
import { NodeFrame } from 'three/webgpu';
import type { TranspiledUniform } from './transpiledUniform.js';
import { TranslatorFault } from '../fault/translatorFault.js';
import { BoundNodeMaterial, boundMaterials, keyProgramOf } from './boundMaterial.js';
import { Specialisation } from '../template/specialisation.js';

const uniform = (isDrawable: boolean) => ({ isDrawable }) as TranspiledUniform;

const SOURCE = { text: 'shader_type spatial;', file: 'res://tint.gdshader' };

const materialOf = (parameters: TranspiledUniform[]) => new BoundNodeMaterial({ parameters, source: SOURCE });

/** A material whose programs fold one specialisation constant, which starts at 0. */
function specialised() {
  const constant = new Specialisation('uint', 0);
  const specialisations = new Map([['packed', constant]]);
  const material = new BoundNodeMaterial({ parameters: [], source: SOURCE, specialisations });
  material.stageWith(() => {});
  return { constant, material };
}

describe('the specialisation constants of a BoundNodeMaterial', () => {
  it('give a program key of their values', () => {
    const { constant, material } = specialised();
    const before = material.customProgramCacheKey();
    constant.value = 64;
    expect(material.customProgramCacheKey()).not.toBe(before);
  });

  it('key the first program on the values its draw writes before three keys it', () => {
    const { constant, material } = specialised();
    material.onBeforeProgram = () => {
      constant.value = 64;
    };
    expect(material.customProgramCacheKey()).toMatch(/\|64$/);
  });

  it('ask for the program of a new value', () => {
    const { constant, material } = specialised();
    const version = material.version;
    constant.value = 64;
    expect(material.version).toBe(version + 1);
  });

  it('emit the stages again for a new value', () => {
    const { constant, material } = specialised();
    let stagings = 0;
    material.stageWith(() => stagings++);
    constant.value = 64;
    expect(stagings).toBe(2);
  });

  it('ask for no program when a binding writes the same value', () => {
    const { constant, material } = specialised();
    const version = material.version;
    constant.value = 0;
    expect(material.version).toBe(version);
  });

  it('stop asking once the material is disposed', () => {
    const { constant, material } = specialised();
    material.dispose();
    expect(constant.readers.size).toBe(0);
  });

  it('resume on the first draw after disposal while a clone remains live', () => {
    const { constant, material } = specialised();
    const stages: (number | boolean)[] = [];
    material.stageWith((target) => {
      if (target === material) stages.push(constant.value);
    });
    const copy = material.clone();
    material.dispose();
    const version = material.version;
    material.customProgramCacheKey();
    constant.value = 1;
    expect(material.version).toBe(version);
    const draw = new NodeFrame();
    draw.material = material;
    keyProgramOf(draw, material, () => material.customProgramCacheKey());
    expect(stages).toEqual([0, 1]);
    const resumed = material.version;
    constant.value = 2;
    expect(material.version).toBe(resumed + 1);
    material.dispose();
    copy.dispose();
    expect(constant.readers.size).toBe(0);
  });

  it('resume once with the values of the new draw after disposal', () => {
    const { constant, material } = specialised();
    const stages: (number | boolean)[] = [];
    material.stageWith(() => stages.push(constant.value));
    material.dispose();
    const version = material.version;
    material.onBeforeProgram = () => {
      constant.value = 3;
    };
    const draw = new NodeFrame();
    draw.material = material;
    keyProgramOf(draw, material, () => material.customProgramCacheKey());
    expect(stages).toEqual([0, 3]);
    expect(material.version).toBe(version);
    material.dispose();
  });

  it('resume only the material being precompiled when the frame still names a different one', () => {
    const { constant, material } = specialised();
    const copy = material.clone();
    const frame = new NodeFrame();
    frame.material = copy;
    material.dispose();
    copy.dispose();
    keyProgramOf(frame, material, () => material.customProgramCacheKey());
    const compiled = material.version;
    const idle = copy.version;
    expect([...boundMaterials()]).toContain(material);
    expect([...boundMaterials()]).not.toContain(copy);
    constant.value = 1;
    expect(material.version).toBe(compiled + 1);
    expect(copy.version).toBe(idle);
    material.dispose();
    expect([...boundMaterials()]).not.toContain(material);
    expect(constant.readers.size).toBe(0);
    constant.value = 2;
    expect(material.version).toBe(compiled + 1);
  });
});

describe('BoundNodeMaterial', () => {
  it('is visible while every uniform can draw', () => {
    expect(materialOf([uniform(true), uniform(true)]).visible).toBe(true);
  });

  it('is not visible while a uniform cannot draw', () => {
    expect(materialOf([uniform(true), uniform(false)]).visible).toBe(false);
  });

  it('is not visible while the caller hides it', () => {
    const material = materialOf([uniform(true)]);
    material.visible = false;
    expect(material.visible).toBe(false);
  });

  it('keeps the gate in a clone', () => {
    const blocked = { isDrawable: false };
    const clone = materialOf([blocked as TranspiledUniform]).clone();
    const hidden = clone.visible;
    blocked.isDrawable = true;
    expect([hidden, clone.visible]).toEqual([false, true]);
  });

  it("keeps the caller's choice, not the gate's answer, in a clone", () => {
    const blocked = { isDrawable: false };
    const clone = materialOf([blocked as TranspiledUniform]).clone();
    blocked.isDrawable = true;
    expect(clone.visible).toBe(true);
  });

  it('keeps its source and its fault hook in a clone', () => {
    const material = materialOf([]);
    material.onTranslatorFault = () => {};
    const clone = material.clone();
    expect([clone.source, clone.onTranslatorFault]).toEqual([SOURCE, material.onTranslatorFault]);
  });

  it('keeps its texture unit refit in a clone, which reads the same specialisations', () => {
    const material = materialOf([]);
    material.onOverTextureUnits = () => true;

    expect(material.clone().onOverTextureUnits).toBe(material.onOverTextureUnits);
  });

  it('has no texture unit refit until its owner gives one (edge case)', () => {
    expect(materialOf([]).onOverTextureUnits).toBeNull();
  });

  it('hands a fault to its hook', () => {
    const material = materialOf([]);
    const faults: TranslatorFault[] = [];
    material.onTranslatorFault = (fault) => faults.push(fault);
    const fault = new TranslatorFault(SOURCE, 'program: Could not pack varying');
    material.reportFault(fault);
    expect(faults).toEqual([fault]);
  });
});

describe('the program two BoundNodeMaterials of equal code share', () => {
  const keyed = (source: string) => {
    const material = materialOf([]);
    material.codeKey = { source, textures: () => [] };
    return material;
  };

  it('is one program key for equal code', () => {
    expect(keyed('colour|equal').customProgramCacheKey()).toBe(keyed('colour|equal').customProgramCacheKey());
  });

  it('is no longer shared once the GPU refuses it, so a later material compiles and reports its own', () => {
    const refused = keyed('colour|refused');
    const shared = refused.customProgramCacheKey();
    refused.refuseSharedProgram();

    expect(keyed('colour|refused').customProgramCacheKey()).not.toBe(shared);
  });
});
