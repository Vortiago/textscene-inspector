import { describe, expect, it } from 'vitest';
import '../r3f/sceneLiveTree';
import { openScene, type Scene } from './openScene';
import { applySceneCommand, SceneCommandLog, watchSceneCommands, type SceneCommand } from './sceneCommands';
import { variant } from './variant';

const SOURCE = `[gd_scene format=3]
[node name="Root" type="Node2D"]
[node name="Child" type="Node2D" parent="."]
`;
const provider = { loadResource: async () => null };

/** A scene that hears `host`'s commands, as a view on another thread does, through a clone of each. */
function mirrorOf(host: Scene) {
  const mirror = openScene({ source: null, provider });
  let applied: Promise<unknown> = Promise.resolve();
  watchSceneCommands(host, (command) => {
    const crossed = structuredClone(command);
    applied = applied.then(() => applySceneCommand(mirror, crossed));
  });
  return { mirror, applied: () => applied };
}

describe('watchSceneCommands', () => {
  it('gives a scene opened later the text the host holds', async () => {
    const host = openScene({ source: SOURCE, provider });
    const { mirror, applied } = mirrorOf(host);
    await applied();
    expect(mirror.getNode('Child').path).toBe('/root/Root/Child');
  });

  it('replays a write made before the mirror opened', async () => {
    const host = openScene({ source: SOURCE, provider });
    await host.getNode('Child').set('z_index', 3);
    const { mirror, applied } = mirrorOf(host);
    await applied();
    expect(await mirror.getNode('Child').get('z_index')).toBe(3);
  });

  it('carries a Variant write across a structured clone', async () => {
    const host = openScene({ source: SOURCE, provider });
    const { mirror, applied } = mirrorOf(host);
    await host.getNode('Child').set('position', variant('Vector2(4, 5)'));
    await applied();
    expect((await mirror.getNode('Child').get('position')) as { text: string }).toMatchObject({
      text: 'Vector2(4, 5)',
    });
  });

  it('names a node argument of a call by its path', () => {
    const log = new SceneCommandLog(SOURCE);
    const commands: SceneCommand[] = [];
    log.watch((command) => commands.push(command));
    const host = openScene({ source: SOURCE, provider });
    log.call('/root/Root', 'is_editable_instance', [host.getNode('Child')]);
    expect(commands.at(-1)).toEqual({
      kind: 'call',
      path: '/root/Root',
      method: 'is_editable_instance',
      args: [{ node: '/root/Root/Child' }],
    });
  });

  it('logs no call that only reads, as the mirror has nothing to change', async () => {
    const host = openScene({ source: SOURCE, provider });
    const commands: SceneCommand[] = [];
    watchSceneCommands(host, (command) => commands.push(command));
    await host.getNode('Child').call('is_class', 'Node2D');
    await host.getNode('Child').call('get_z_index');
    expect(commands.map(({ kind }) => kind)).toEqual(['source']);
  });

  it('replays a call that writes, such as a setter', async () => {
    const host = openScene({ source: SOURCE, provider });
    const { mirror, applied } = mirrorOf(host);
    await host.getNode('Child').call('set_z_index', 3);
    await applied();
    expect(await mirror.getNode('Child').get('z_index')).toBe(3);
  });

  it('drops the writes of the old text when the text changes', async () => {
    const host = openScene({ source: SOURCE, provider });
    const { mirror, applied } = mirrorOf(host);
    await host.getNode('Child').set('z_index', 3);
    host.setSource(SOURCE.replace('Child', 'Other'));
    await applied();
    expect(await mirror.getNode('Other').get('z_index')).toBe(0);
  });

  it('stops telling a listener after its removal', async () => {
    const host = openScene({ source: SOURCE, provider });
    const commands: SceneCommand[] = [];
    const stop = watchSceneCommands(host, (command) => commands.push(command));
    stop();
    await host.getNode('Child').set('z_index', 3);
    expect(commands).toHaveLength(1);
  });
});
