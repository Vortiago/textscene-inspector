// @vitest-environment node
import { collectGarbage } from '../../utils/collectGarbage.testkit';
import { expect, it } from 'vitest';
import { SHADER_MODE } from '../materials/fogmaterial/shaderMode';
import { ENVIRONMENT } from '../environment/kind';
import { loaderServing } from '../testing/servingResourceLoader';
import { loaderSnapshots, NO_LOADER } from './loaderSnapshots';
import type { ResourceSnapshot } from './read';
import { sceneTables } from './reading.testkit';
import { nodeReference } from './scopedReference';

function readEnvironment(snapshot: ResourceSnapshot, id: string, properties = '') {
  const tables = sceneTables(`[sub_resource type="Environment" id="${id}"]\n${properties}`);
  const answer = snapshot.read(nodeReference(`SubResource("${id}")`, tables), ENVIRONMENT);
  if (answer.status !== 'loaded') throw new Error(`expected ${id} to load`);
  return { tables, answer };
}

function closedEnvironment(snapshot: ResourceSnapshot, id: string, properties: string) {
  const { tables, answer } = readEnvironment(snapshot, id, properties);
  return [new WeakRef(tables), new WeakRef(answer.value)];
}

it.each(['one loader', 'no loader'])(
  'releases closed Environments while another scene stays open with %s',
  async (host) => {
    const source = host === 'one loader' ? loaderSnapshots(loaderServing({})) : NO_LOADER;
    const snapshot = source.current();
    const open = readEnvironment(snapshot, 'open', '');
    const closed = [
      ...closedEnvironment(snapshot, 'plain', ''),
      ...closedEnvironment(snapshot, 'with_sky', 'sky = SubResource("sky")'),
    ];
    await collectGarbage(closed);

    for (const ref of closed) expect(ref.deref()).toBeUndefined();
    expect(source.current().read(nodeReference('SubResource("open")', open.tables), ENVIRONMENT)).toBe(
      open.answer
    );
  }
);

it('keeps each live Environment when reparsed scenes share a built-in ID and loader', async () => {
  const source = loaderSnapshots(loaderServing({}));
  const read = (mode: number) => {
    source.restart();
    return readEnvironment(source.current(), 'env', `background_mode = ${mode}`).answer.value;
  };
  const first = read(1);
  expect(read(1)).toBe(first);
  const second = read(2);
  await collectGarbage();

  expect(first.properties.background_mode).toBe(1);
  expect(second.properties.background_mode).toBe(2);
  expect(second).not.toBe(first);
  expect(read(1)).toBe(first);
  expect(read(2)).toBe(second);
});

it('releases the values of discarded edits to one built-in ID', async () => {
  const source = loaderSnapshots(loaderServing({}));
  const open = readEnvironment(source.current(), 'env').answer.value;
  const closed = Array.from({ length: 100 }, (_, edit) =>
    closedEnvironment(source.current(), 'env', `background_energy_multiplier = ${edit}`)
  );
  await collectGarbage();

  for (const ref of closed.flat()) expect(ref.deref()).toBeUndefined();
  expect(readEnvironment(source.current(), 'env').answer.value).toBe(open);
});

it('reuses the public Environment value held across a reparse', async () => {
  const source = loaderSnapshots(loaderServing({}));
  const value = readEnvironment(source.current(), 'kept').answer.value;
  source.restart();
  await collectGarbage();

  expect(readEnvironment(source.current(), 'kept').answer.value).toBe(value);
});

it('reuses the Read of a primitive shader mode held across a reparse', async () => {
  const source = loaderSnapshots(loaderServing({}));
  const read = () => {
    const tables = sceneTables('[sub_resource type="VisualShader" id="shader"]\nmode = 4');
    return source.current().read(nodeReference('SubResource("shader")', tables), SHADER_MODE);
  };
  const first = read();
  source.restart();
  await collectGarbage();

  expect(first.value).toBe(4);
  expect(read()).toBe(first);
});
