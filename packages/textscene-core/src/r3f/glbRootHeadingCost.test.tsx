import { expect, it, vi } from 'vitest';
import * as headings from '../resources/layerRawOverride';
import { hostSource, mountGlbScene, seedModel } from './glbRoot.testkit';

vi.mock('../resources/layerRawOverride', { spy: true });

const SIBLINGS = ['A', 'B', 'C', 'D']
  .map((name) => `[node name="${name}" parent="." instance=ExtResource("mesh")]\nvisible = true`)
  .join('\n');

it('parses each GLB heading once at the mount, and one heading for one write', async () => {
  const layered = vi.mocked(headings.layerInstanceHeading);
  layered.mockClear();
  const { write, isDrawn } = await mountGlbScene(
    hostSource({ siblings: SIBLINGS }),
    await seedModel('plain')
  );
  expect(layered).toHaveBeenCalledTimes(5);

  layered.mockClear();
  await write('Root/Target', { visible: 'false' });
  expect(isDrawn()).toBe(false);
  expect(layered).toHaveBeenCalledTimes(1);
});
