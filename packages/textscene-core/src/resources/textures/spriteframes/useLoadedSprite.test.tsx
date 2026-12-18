import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { overlayPropertyWrites } from '../../../parser/overridePropertyWrites';
import { parseTresFile } from '../../../parser/parsedResource';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../ResourceLoaderContext';
import { createFakeResourceLoader } from '../../testing/createFakeResourceLoader';
import { subResource } from '../../../testing/subResource';
import { useLoadedSprite } from './useLoadedSprite';

const clip = (name: string) => `{"frames": [], "loop": true, "name": &"${name}", "speed": 5.0}`;
const IDLE = subResource('SpriteFrames', 'idle', { animations: `[${clip('idle')}]` });
const RUN_IDLE = subResource('SpriteFrames', 'run_idle', { animations: `[${clip('run')}, ${clip('idle')}]` });
const TRES = `[gd_resource type="SpriteFrames" format=3]\n\n[resource]\nanimations = [${clip('jump')}]\n`;
const EXTERNAL = [{ id: 'jump', type: 'SpriteFrames', path: 'res://jump.tres' }];

function renderSprite(raw: Record<string, string>) {
  const fake = createFakeResourceLoader();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider internalResources={[IDLE, RUN_IDLE]} externalResources={EXTERNAL}>
        {children}
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  return { fake, ...renderHook(() => useLoadedSprite(raw), { wrapper }) };
}

describe('useLoadedSprite', () => {
  it('picks the animation against each SpriteFrames written', () => {
    const raw = overlayPropertyWrites(
      { sprite_frames: 'SubResource("idle")' },
      { sprite_frames: 'SubResource("run_idle")' }
    );
    expect(renderSprite(raw).result.current!.animation).toBe('idle');
  });

  it('is null while a SpriteFrames file loads, then picks from it', () => {
    const { fake, result } = renderSprite({ sprite_frames: 'ExtResource("jump")' });
    expect(result.current).toBeNull();
    act(() => fake.resources._resolve('res://jump.tres', parseTresFile(TRES)));
    expect(result.current!.animation).toBe('jump');
  });

  it('holds no frames for a SpriteFrames that fails to load', () => {
    const { fake, result } = renderSprite({ sprite_frames: 'ExtResource("jump")' });
    act(() => fake.resources._fail('res://jump.tres', 'missing'));
    expect(result.current!.clip()).toBeUndefined();
  });
});
