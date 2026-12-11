import * as THREE from 'three';
import { vi } from 'vitest';
import { loadedValue } from '../../reading/reading.testkit';
import { TEXTURE_2D } from '../texture2d/kind';
import { AnimatedTexturePlayers } from './players';

export function renderer() {
  const handles = new WeakMap<THREE.Texture, object>();
  const get = (texture: THREE.Texture) => {
    const value = handles.get(texture) ?? {};
    handles.set(texture, value);
    return value;
  };
  const initTexture = vi.fn((texture: THREE.Texture) => Object.assign(get(texture), { __webglTexture: {} }));
  return { properties: { get }, initTexture } as unknown as THREE.WebGLRenderer;
}

export function frame(red: number, width: number) {
  const bytes = new Uint8Array(width * 4);
  for (let i = 0; i < width; i++) bytes.set([red, 255 - red, 0, 255], i * 4);
  const texture = new THREE.DataTexture(bytes, width, 1);
  texture.needsUpdate = true;
  return { rid: texture, size: { width, height: 1 } };
}

export function setup(properties = '') {
  const source = loadedValue(
    TEXTURE_2D,
    'SubResource("movie")',
    `
[sub_resource type="GradientTexture2D" id="a"]
[sub_resource type="GradientTexture2D" id="b"]
[sub_resource type="AnimatedTexture" id="movie"]
frames = 2
frame_0/texture = SubResource("a")
frame_0/duration = 0.25
frame_1/texture = SubResource("b")
frame_1/duration = 0.25
${properties}`
  );
  if (source.form !== 'animated') throw new Error('Expected AnimatedTexture');
  const players = new AnimatedTexturePlayers();
  const player = players.player(source);
  const red = frame(255, 1);
  const green = frame(0, 2);
  player.setImage(0, red);
  player.setImage(1, green);
  return { players, player, red, green, gl: renderer() };
}
