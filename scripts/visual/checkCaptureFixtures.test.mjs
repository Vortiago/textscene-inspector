import { expect, it } from 'vitest';
import { checkCaptureFixtures } from './checkCaptureFixtures.mjs';
import { fixtureCheckout, stored, unstored } from './fixtureCheckout.testkit.mjs';

const scenes = [{ file: 'unit-box-mesh.tscn' }];

it('accepts a stored pose in a checkout without its own capture guard', async () => {
  await checkCaptureFixtures(scenes, fixtureCheckout(stored).root);
}, 30000);

it('rejects a bad pose even when the tool has a valid fixture of the same name', async () => {
  await expect(checkCaptureFixtures(scenes, fixtureCheckout(unstored).root)).rejects.toThrow(
    'nonstored position'
  );
}, 30000);

it('requires a complete scene for capture even for intentional missing references', async () => {
  await expect(checkCaptureFixtures([{ file: 'test-missing-external-scene.tscn' }])).rejects.toThrow(
    'references missing scene'
  );
}, 30000);
