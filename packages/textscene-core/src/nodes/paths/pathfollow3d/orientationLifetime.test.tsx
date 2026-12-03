import { expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { Path3DCurveProvider } from '../../../r3f/contexts/Path3DCurveContext';
import { bankedCurve } from '../../../resources/curves/curve3d/bankedCurve.testkit';
import * as baking from '../../../resources/curves/curve3d/bake';
import * as posture from '../../../resources/curves/curve3d/posture';
import { PathFollow3DRotationMode as Mode } from '../../../godot/scene/pathFollow3d';
import { PathFollow3D } from './Component';
import { parsePathFollow3D } from './parser';
import type { Curve3DData } from '../../../resources/curves/curve3d/types';
import type { TscnNode } from '../../../parser/types';

vi.mock('../../../resources/curves/curve3d/bake', { spy: true });
vi.mock('../../../resources/curves/curve3d/posture', { spy: true });

it('builds frames only when a rotating follower first needs them on each curve', async () => {
  const frames = vi.mocked(posture.transportUp);
  const bake = vi.mocked(baking.bakeCurve3D).mockClear();
  const curve = bankedCurve();
  const changed = bankedCurve({ bake_interval: '0.1' });
  const node = (mode: number): TscnNode => ({
    name: 'Follow',
    type: 'PathFollow3D',
    rawProperties: {},
    children: [],
    properties: parsePathFollow3D(
      { type: 'node', attributes: { name: 'Follow', type: 'PathFollow3D' } },
      { progress: '1.7', rotation_mode: String(mode) }
    ),
  });
  const none = node(Mode.NONE);
  const xyz = node(Mode.XYZ);
  function peers(value: Curve3DData, first: TscnNode, second: TscnNode) {
    return (
      <NodePathProvider path="Track">
        <Path3DCurveProvider value={value}>
          <NodePathProvider path="Track/A">
            <PathFollow3D node={first} />
          </NodePathProvider>
          <NodePathProvider path="Track/B">
            <PathFollow3D node={second} />
          </NodePathProvider>
        </Path3DCurveProvider>
      </NodePathProvider>
    );
  }
  const renderer = await ReactThreeTestRenderer.create(peers(curve, none, none));
  try {
    expect(frames).toHaveBeenCalledTimes(0);
    expect(bake).toHaveBeenCalledTimes(1);
    await renderer.update(peers(curve, xyz, none));
    expect(frames).toHaveBeenCalledTimes(1);
    await renderer.update(peers(curve, xyz, xyz));
    await renderer.update(peers(curve, none, none));
    await renderer.update(peers(curve, none, xyz));
    expect(frames).toHaveBeenCalledTimes(1);
    expect(bake).toHaveBeenCalledTimes(1);
    await renderer.update(peers(changed, none, none));
    expect(bake).toHaveBeenCalledTimes(2);
    expect(frames).toHaveBeenCalledTimes(1);
    await renderer.update(peers(changed, xyz, xyz));
    expect(frames).toHaveBeenCalledTimes(2);
  } finally {
    await renderer.unmount();
    frames.mockRestore();
  }
});
