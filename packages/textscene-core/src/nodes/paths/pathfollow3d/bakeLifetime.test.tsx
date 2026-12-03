import { expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { Path3DCurveProvider } from '../../../r3f/contexts/Path3DCurveContext';
import { bankedCurve } from '../../../resources/curves/curve3d/bankedCurve.testkit';
import * as baking from '../../../resources/curves/curve3d/bake';
import { PathFollow3D } from './Component';
import { parsePathFollow3D } from './parser';
import * as following from './followTransform';
import type { Curve3DData } from '../../../resources/curves/curve3d/types';
import type { TscnNode } from '../../../parser/types';

vi.mock('../../../resources/curves/curve3d/bake', { spy: true });

it('shares the bake across direct followers and paths until the held curve changes', async () => {
  const bake = vi.mocked(baking.bakeCurve3D);
  const follow = vi.spyOn(following, 'computeFollowTransform');
  const node: TscnNode = {
    name: 'Follow',
    type: 'PathFollow3D',
    rawProperties: {},
    children: [],
    properties: parsePathFollow3D(
      { type: 'node', attributes: { name: 'Follow', type: 'PathFollow3D' } },
      { progress: '1.7' }
    ),
  };
  function paths(curve: Curve3DData, followers: boolean) {
    return (
      <>
        {['A', 'B'].map((path) => (
          <NodePathProvider key={path} path={path}>
            <Path3DCurveProvider value={curve}>
              {followers && (
                <NodePathProvider path={path + '/Follow'}>
                  <PathFollow3D node={node} />
                </NodePathProvider>
              )}
            </Path3DCurveProvider>
          </NodePathProvider>
        ))}
      </>
    );
  }
  try {
    const curve = bankedCurve();
    const renderer = await ReactThreeTestRenderer.create(paths(curve, false));
    expect(bake).toHaveBeenCalledTimes(0);
    await renderer.update(paths(curve, true));
    expect(bake).toHaveBeenCalledTimes(1);
    expect(follow).toHaveBeenCalledTimes(2);
    await renderer.update(paths(curve, true));
    expect(bake).toHaveBeenCalledTimes(1);
    expect(follow).toHaveBeenCalledTimes(2);
    await renderer.update(paths(bankedCurve({ bake_interval: '0.1' }), true));
    expect(bake).toHaveBeenCalledTimes(2);
    expect(follow).toHaveBeenCalledTimes(4);
    await renderer.unmount();
  } finally {
    bake.mockRestore();
    follow.mockRestore();
  }
});
