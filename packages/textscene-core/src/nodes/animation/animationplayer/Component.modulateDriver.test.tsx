/**
 * Value-track driving (ADR-0017): a `value` track on `Decal:modulate` is sampled, interpolated, and
 * pushed through the AnimatedValue registry. The decal's projection is invisible to the
 * test-renderer, so a probe on the decal's `useAnimatedValue` seam reads the pushed value.
 * `modulate.a` is what a decal folds into its projection opacity (`albedo_mix × modulate.a`).
 */
import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { AnimationPlayer } from './Component';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { AnimatedValueProvider, useAnimatedValue } from '../../../r3f/contexts/AnimatedValueContext';
import {
  AnimationTransportProvider,
  useAnimationTransport,
  type AnimationTransport,
} from '../../../r3f/contexts/AnimationTransportContext';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { SceneStack } from '../../../r3f/testing/SceneStack';
import type { TscnInternalResource } from '../../../parser/types';
import { animationPlayerNode, LIB_LIBRARY } from './animationPlayerNode.testkit';
import type { AnimationPlayerProperties } from './types';

const DECAL_PATH = 'Holder/Decal';
const AP_PATH = 'Holder/AnimationPlayer';
const LOADER = createFakeResourceLoader().loader;

// "fade": Decal:modulate alpha 1 → 0 over 1s, linear (interp=1). No transform tracks. "still" has no track.
const INTERNAL: TscnInternalResource[] = [
  {
    id: 'Lib',
    type: 'AnimationLibrary',
    data: { _data: '{\n"fade": SubResource("A"),\n"still": SubResource("B")\n}' },
  },
  { id: 'B', type: 'Animation', data: { length: '1.0' } },
  {
    id: 'A',
    type: 'Animation',
    data: {
      length: '1.0',
      'tracks/0/type': '"value"',
      'tracks/0/path': 'NodePath("Decal:modulate")',
      'tracks/0/interp': '1',
      'tracks/0/keys':
        '{\n"times": PackedFloat32Array(0, 1),\n"values": [Color(1, 1, 1, 1), Color(1, 1, 1, 0)]\n}',
    },
  },
];

let transport: AnimationTransport;
function Capture() {
  transport = useAnimationTransport();
  return null;
}

// Stands in for the Decal target: subscribes to the SAME `modulate` value seam
// the Decal component uses, so it receives whatever the driver pushes for
// `Holder/Decal:modulate`.
let probedModulate: readonly number[] | null = null;
function ModulateProbe() {
  probedModulate = useAnimatedValue<readonly number[]>('modulate', (v) => v);
  return null;
}

function sceneOf(player: Partial<AnimationPlayerProperties> = {}) {
  return (
    <SceneStack loader={LOADER} scene={{ internalResources: INTERNAL, externalResources: [] }}>
      <AnimatedValueProvider>
        <AnimationTransportProvider>
          <Capture />
          {/* A named ancestor so the player's root_node (`..`) resolves. */}
          <group name="Holder">
            <NodePathProvider path={DECAL_PATH}>
              <ModulateProbe />
            </NodePathProvider>
            <NodePathProvider path={AP_PATH}>
              <AnimationPlayer
                node={animationPlayerNode({ autoplay: 'fade', libraries: LIB_LIBRARY, ...player })}
              />
            </NodePathProvider>
          </group>
        </AnimationTransportProvider>
      </AnimatedValueProvider>
    </SceneStack>
  );
}

async function mount() {
  probedModulate = null;
  return ReactThreeTestRenderer.create(sceneOf());
}

const settle = () => ReactThreeTestRenderer.act(async () => {});
const select = (path: string | null) => ReactThreeTestRenderer.act(async () => transport.setActivePath(path));

describe('AnimationPlayer drives Decal:modulate (ADR-0017)', () => {
  it('pushes nothing while the player is not driving — the target keeps its authored modulate', async () => {
    await mount();
    expect(probedModulate).toBeNull();
  });

  it('pushes the interpolated modulate alpha as it fades', async () => {
    const r = await mount();
    await select(AP_PATH);
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.5); // mixer playhead → 0.5s
    await r.advanceFrames(1, 0); // let the value sampler read the updated playhead
    await settle();
    // alpha lerps 1 → 0 over 1s, so at 0.5s the pushed modulate.a → 0.5.
    expect(probedModulate).not.toBeNull();
    expect(probedModulate![3]).toBeCloseTo(0.5, 2);
  });

  it('holds the values of the drawn clip when another clip is chosen while it is inactive', async () => {
    const r = await mount();
    await select(AP_PATH);
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.5);
    await r.update(sceneOf({ active: false }));
    await ReactThreeTestRenderer.act(async () => transport.selectClip('still'));
    await r.advanceFrames(2, 0.1);
    expect(probedModulate?.[3]).toBeCloseTo(0.5, 2);
    await r.update(sceneOf());
    await r.advanceFrames(2, 0.1);
    expect(probedModulate).toBeNull();
  });

  it('releases the target (pushes null) on stop', async () => {
    const r = await mount();
    await select(AP_PATH);
    await ReactThreeTestRenderer.act(async () => transport.play());
    await r.advanceFrames(1, 0.5);
    await r.advanceFrames(1, 0);
    await settle();
    expect(probedModulate![3]).toBeCloseTo(0.5, 2);
    await ReactThreeTestRenderer.act(async () => transport.stop());
    await settle();
    expect(probedModulate).toBeNull(); // released → authored modulate shows again
  });
});
