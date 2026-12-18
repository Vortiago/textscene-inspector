import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { canvasShaderTime } from './canvasShaderTime';
import { useSteppedPose } from './useSteppedPose';

/** A pose that counts the seconds its steps moved it, drawn as the probe group's name. */
function Probe({ start, advance }: { start: number; advance: ((delta: number) => number | null) | null }) {
  const pose = useSteppedPose(start, advance);
  return <group name={`pose-${pose}`} />;
}

/** Written only by `Renderer`, on each render. */
let gl: THREE.WebGLRenderer | undefined;

function Renderer() {
  gl = useThree((state) => state.gl);
  return null;
}

const tree = (start: number, advance: ((delta: number) => number | null) | null) => (
  <>
    <Renderer />
    <Probe start={start} advance={advance} />
  </>
);

async function mounted(start: number, advance: ((delta: number) => number | null) | null) {
  const renderer = await ReactThreeTestRenderer.create(tree(start, advance));
  return { renderer, time: canvasShaderTime(gl!) };
}

const poseOf = (renderer: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>) =>
  renderer.scene.children[0]!.props.name as string;

describe('useSteppedPose', () => {
  it('draws the pose a frame that moved shader TIME steps to', async () => {
    let seconds = 0;
    const { renderer, time } = await mounted(0, (delta) => (seconds += delta));
    time.advance(1, 0.25, 3600);
    await ReactThreeTestRenderer.act(() => renderer.advanceFrames(1, 0.25));
    expect(poseOf(renderer)).toBe('pose-0.25');
  });

  it('holds the pose through a frame that held shader TIME', async () => {
    const { renderer, time } = await mounted(0, (delta) => delta);
    time.advance(1, 0, 3600);
    await ReactThreeTestRenderer.act(() => renderer.advanceFrames(1, 0.25));
    expect(poseOf(renderer)).toBe('pose-0');
  });

  it('holds the pose through a frame whose step ran no step of its own', async () => {
    const { renderer, time } = await mounted(0, () => null);
    time.advance(1, 0.25, 3600);
    await ReactThreeTestRenderer.act(() => renderer.advanceFrames(1, 0.25));
    expect(poseOf(renderer)).toBe('pose-0');
  });

  it('draws a new start pose in place of a stepped one (edge case)', async () => {
    const { renderer, time } = await mounted(0, (delta) => delta);
    time.advance(1, 0.25, 3600);
    await ReactThreeTestRenderer.act(() => renderer.advanceFrames(1, 0.25));
    await renderer.update(tree(5, (delta) => delta));
    expect(poseOf(renderer)).toBe('pose-5');
  });
});
