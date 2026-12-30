import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { nameInClips } from './nameInClips';

describe('nameInClips', () => {
  const namedObject = (name: string) => Object.assign(new THREE.Object3D(), { name });

  it('is the name of the object', () => {
    expect(nameInClips(namedObject('Arm'))).toBe('Arm');
  });

  it('is the uuid of an object with no name', () => {
    const unnamed = namedObject('');
    expect(nameInClips(unnamed)).toBe(unnamed.uuid);
  });

  it('is the new uuid of a clone with no name', () => {
    const unnamed = namedObject('');
    const clone = unnamed.clone();
    expect(nameInClips(clone)).toBe(clone.uuid);
  });
});
