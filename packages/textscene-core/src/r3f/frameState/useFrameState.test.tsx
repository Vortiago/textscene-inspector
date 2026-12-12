import { describe, expect, it } from 'vitest';
import { useRef } from 'react';
import type * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useFrameState } from './useFrameState';

/** The name each frame's draw sees, read by a frame callback that runs after the write, as the draw does. */
function drawnNames(write: (frame: number) => number) {
  const drawn: string[] = [];
  function Item() {
    const [count, setCount] = useFrameState(0);
    const frame = useRef(0);
    const mesh = useRef<THREE.Mesh>(null);
    useFrame(() => setCount(write((frame.current += 1))));
    useFrame(() => drawn.push(mesh.current!.name), 1);
    return <mesh ref={mesh} name={`count ${count}`} />;
  }
  return { Item, drawn };
}

describe('useFrameState', () => {
  it('renders a value a frame writes before that frame draws', async () => {
    const { Item, drawn } = drawnNames((frame) => frame);
    const renderer = await ReactThreeTestRenderer.create(<Item />);
    for (let frame = 0; frame < 3; frame++) await renderer.advanceFrames(1, 0);
    expect(drawn).toEqual(['count 1', 'count 2', 'count 3']);
  });

  it('keeps the value a frame writes again unchanged', async () => {
    const { Item, drawn } = drawnNames(() => 7);
    const renderer = await ReactThreeTestRenderer.create(<Item />);
    for (let frame = 0; frame < 2; frame++) await renderer.advanceFrames(1, 0);
    expect(drawn).toEqual(['count 7', 'count 7']);
  });
});
