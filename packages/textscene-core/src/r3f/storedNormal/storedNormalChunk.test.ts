import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { installGodotStoredNormal } from './storedNormalChunk';

const threeChunks = {
  common: THREE.ShaderChunk.common,
  beginnormal_vertex: THREE.ShaderChunk.beginnormal_vertex,
};

afterEach(() => {
  Object.assign(THREE.ShaderChunk, threeChunks);
});

describe('installGodotStoredNormal', () => {
  it('reads the object normal as Godot stores it', () => {
    installGodotStoredNormal();

    expect(THREE.ShaderChunk.beginnormal_vertex).toContain(
      'vec3 objectNormal = godotStoredNormal( vec3( normal ) );'
    );
  });

  it('reads the object tangent as Godot stores it, its binormal sign in the y lane', () => {
    installGodotStoredNormal();

    expect(THREE.ShaderChunk.beginnormal_vertex).toContain(
      'vec3 objectTangent = godotStoredTangent( tangent );'
    );
  });

  it('truncates each lane to 16 bits, as the cast in rendering_server.cpp:617 does', () => {
    installGodotStoredNormal();

    expect(THREE.ShaderChunk.common).toContain('floor( clamp( lanes * 65535.0, 0.0, 65535.0 ) ) / 65535.0');
  });

  it("decodes the lanes with the vertex stage's oct_to_vec3, which leaves a zero lane unmoved", () => {
    installGodotStoredNormal();

    expect(THREE.ShaderChunk.common).toContain('v.xy += t * - sign( v.xy );');
  });

  it('is installed once however often it is called', () => {
    installGodotStoredNormal();
    const once = THREE.ShaderChunk.common;
    installGodotStoredNormal();

    expect(THREE.ShaderChunk.common).toBe(once);
  });
});
