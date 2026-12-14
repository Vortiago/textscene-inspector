import { beforeAll, describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { makeNode } from '../../../parser/testing/parserKit';
import { registeredComponent } from '../../../r3f/testing/registeredComponent';
import { ViewShowProvider } from '../../../r3f/viewShow/ViewShowContext';
import { CanvasWorkspaceProvider } from '../../../r3f/contexts/CanvasWorkspaceContext';
import { useSceneParticleCollisions } from '../../../r3f/particleCollisions/sceneParticleCollisions';
import { loadParticleEmitter as load2D } from '../../2d/particles/gpuparticles2d/emitterModule';
import { loadParticleEmitter as load3D } from '../../3d/particles/gpuparticles3d/emitterModule';
import { useSettledParticles } from './useSettledParticles';
import '../../../r3f/nodes/index';
import '../../../parser/TscnParser';

vi.mock('./useSettledParticles', () => ({
  useSettledParticles: vi.fn(() => ({ settled: null, textureSlots: null })),
}));

beforeAll(async () => {
  await Promise.all([load2D(), load3D()]);
});

describe('GPU particles in the preview', () => {
  it.each(['GPUParticles2D', 'GPUParticles3D'])('only settles %s with particles enabled', async (type) => {
    const Emitter = registeredComponent(type);
    const view = (particles: boolean, amount: string) => (
      <ViewShowProvider quality={{ particles }}>
        <CanvasWorkspaceProvider workspace={type === 'GPUParticles2D' ? '2d' : '3d'}>
          <Emitter node={makeNode('Emitter', type, { rawProperties: { amount } })}>
            <group name="Child" />
          </Emitter>
        </CanvasWorkspaceProvider>
      </ViewShowProvider>
    );
    const settle = vi.mocked(useSettledParticles);
    settle.mockClear();
    const renderer = await ReactThreeTestRenderer.create(view(false, '4'));
    const child = renderer.scene.findByProps({ name: 'Child' }).instance;
    await renderer.update(view(false, '7'));
    expect(settle).not.toHaveBeenCalled();
    await renderer.update(view(true, '7'));
    expect(settle.mock.lastCall![0].emitter.amount).toBe(7);
    expect(renderer.scene.findByProps({ name: 'Child' }).instance).toBe(child);
    settle.mockClear();
    await renderer.update(view(false, '8'));
    expect(settle).not.toHaveBeenCalled();
  });

  it('withdraws collision height fields and keeps their children while particles are disabled', async () => {
    const type = 'GPUParticlesCollisionHeightField3D';
    const Volume = registeredComponent(type);
    const counts: number[] = [];
    function Probe() {
      counts.push(useSceneParticleCollisions().length);
      return null;
    }
    const view = (particles: boolean) => (
      <ViewShowProvider quality={{ particles }}>
        <Volume node={makeNode('Field', type)}>
          <group name="Child" />
        </Volume>
        <Probe />
      </ViewShowProvider>
    );
    const renderer = await ReactThreeTestRenderer.create(view(true));
    const child = renderer.scene.findByProps({ name: 'Child' }).instance;
    expect(counts.at(-1)).toBe(1);
    await renderer.update(view(false));
    expect(counts.at(-1)).toBe(0);
    expect(renderer.scene.findByProps({ name: 'Child' }).instance).toBe(child);
    await renderer.update(view(true));
    expect(counts.at(-1)).toBe(1);
  });
});
