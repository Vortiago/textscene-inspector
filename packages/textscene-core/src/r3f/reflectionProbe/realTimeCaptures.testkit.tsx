import type * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { type Environment, useOwnEnvironment } from '../environment/sceneEnvironment';
import { registerCapturedSky } from './realTimeCaptures';

/** A sky that records the cull mask of each step, in a state a test sets. */
export function recordedSky(scene: THREE.Scene, environment: Environment, state = '') {
  const steps: number[] = [];
  const sky = { step: (cullMask: number) => void steps.push(cullMask), state: () => recorded.state };
  const recorded = { steps, state, unregister: registerCapturedSky(scene, environment, sky) };
  return recorded;
}

/** The scene of a world that owns `environment`. */
export async function worldScene(environment: Environment | null): Promise<THREE.Scene> {
  function World() {
    useOwnEnvironment(environment);
    return null;
  }
  const world = await ReactThreeTestRenderer.create(<World />);
  return world.scene.instance as THREE.Scene;
}
