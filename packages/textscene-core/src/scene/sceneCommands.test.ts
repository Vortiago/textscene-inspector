import { describe, expect, it } from 'vitest';
import '../r3f/sceneLiveTree';
import { openScene, type Scene } from './openScene';
import {
  applySceneCommand,
  commandValue,
  keepSceneCommands,
  SceneCommandLog,
  sceneValueOf,
  watchSceneCommands,
  type SceneCommand,
} from './sceneCommands';
import { variant } from './variant';
import { openPlayers } from './playback/playbackScene.testkit';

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
    log.callStarted('/root/Root', 'is_editable_instance', [host.getNode('Child')])(true);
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

  it('logs no call that only reads the playback', async () => {
    const host = openPlayers();
    await host.getNode('Player').call('play', 'walk');
    const commands: SceneCommand[] = [];
    watchSceneCommands(host, (command) => commands.push(command));
    commands.length = 0;

    await host.getNode('Player').call('is_playing');
    await host.getNode('Player').call('get_current_animation');

    expect(commands).toEqual([]);
  });

  it('replays a call and a later write in the order the host made them', async () => {
    const host = openScene({ source: SOURCE, provider });
    const { mirror, applied } = mirrorOf(host);
    const child = host.getNode('Child');

    await Promise.all([child.call('set_z_index', 3), child.set('z_index', 5)]);
    await applied();

    expect(await mirror.getNode('Child').get('z_index')).toBe(5);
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

describe('keepSceneCommands', () => {
  it('lets watchSceneCommands read the log kept for a scene', () => {
    const scene = {} as Scene;
    const commands: SceneCommand[] = [];
    keepSceneCommands(scene, new SceneCommandLog('text'));
    watchSceneCommands(scene, (command) => commands.push(command));
    expect(commands).toEqual([{ kind: 'source', source: 'text' }]);
  });

  it('leaves a scene with no kept log refused by watchSceneCommands', () => {
    expect(() => watchSceneCommands({ rootScenePath: '/root' } as Scene, () => {})).toThrow(
      /expected a scene openScene made, got one of \/root without/
    );
  });
});

describe('commandValue', () => {
  it.each([true, 3.5, 'text', ''])('keeps the plain value %j', (value) => {
    expect(commandValue(value)).toBe(value);
  });

  it('crosses a Variant as its text', () => {
    expect(commandValue(variant('Vector2(1, 2)'))).toEqual({ variant: 'Vector2(1, 2)' });
  });
});

describe('sceneValueOf', () => {
  it.each([false, 0, 'text'])('keeps the plain value %j', (value) => {
    expect(sceneValueOf(value)).toBe(value);
  });

  it('makes a Variant of the text a command carries', () => {
    expect(sceneValueOf({ variant: 'Vector2(1, 2)' })).toEqual(variant('Vector2(1, 2)'));
  });
});
