import { afterEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import type { Scene } from '../openScene';
import { livePathOf } from '../nodePathWalk';
import { PLAYERS, draw, end, openPlayers, playbackOf, textOf } from './playbackScene.testkit';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AnimationPlayer play', () => {
  it('plays the named animation from its start', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play', 'walk');
    expect(await player.call('is_playing')).toBe(true);
    expect(textOf(await player.get('current_animation'))).toBe('&"walk"');
    expect(playbackOf(scene, 'Player')).toMatchObject({ animation: 'walk', isPlaying: true, playhead: 0 });
  });

  it("throws Godot's error for an animation no library holds", async () => {
    const player = openPlayers().getNode('Player');
    await expect(player.call('play', 'fly')).rejects.toThrow('Animation not found: fly.');
  });

  it('plays the assigned animation again for an empty name', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play', 'jump');
    await player.call('stop');
    await player.call('play');
    expect(playbackOf(scene, 'Player')).toMatchObject({ animation: 'jump', isPlaying: true, playhead: 0 });
  });

  it('plays the autoplay animation for an empty name, which a running scene assigned on ready', async () => {
    const scene = openPlayers();
    await scene.getNode('Auto').call('play');
    expect(playbackOf(scene, 'Auto')).toMatchObject({ animation: 'walk', isPlaying: true });
  });

  it('takes the custom speed of play', async () => {
    const scene = openPlayers();
    await scene.getNode('Player').call('play', 'walk', -1, 2);
    expect(playbackOf(scene, 'Player')!.speed).toBe(2);
  });

  it('keeps playing a playing animation that is played again, at its new speed', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play', 'walk');
    const { seeks } = playbackOf(scene, 'Player')!;
    await player.call('play', 'walk', -1, 3);
    expect(playbackOf(scene, 'Player')).toMatchObject({ seeks, speed: 3 });
  });

  it('starts an ended animation again from its start', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play', 'jump');
    end(scene, 'Player', 0.5);
    expect(await player.call('is_playing')).toBe(false);
    await player.call('play');
    expect(playbackOf(scene, 'Player')).toMatchObject({ isPlaying: true, playhead: 0 });
  });

  it('tells an observer of the player that a call moved its playback', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    let heard = 0;
    scene.observe(player.path, () => heard++);
    await player.call('play', 'walk');
    await Promise.resolve();
    expect(heard).toBe(1);
  });

  it('frees the playback with a new text', async () => {
    const scene = openPlayers();
    await scene.getNode('Player').call('play', 'walk');
    scene.setSource(`${PLAYERS}\n`);
    expect(playbackOf(scene, 'Player')).toBeNull();
  });
});

describe('AnimationPlayer play from the end and backwards', () => {
  it('starts a new animation at its end for from_end', async () => {
    const scene = openPlayers();
    await scene.getNode('Player').call('play', 'jump', -1, 1, true);
    expect(playbackOf(scene, 'Player')).toMatchObject({ animation: 'jump', playhead: 0.5, speed: 1 });
  });

  it('plays backwards from the end for play_backwards', async () => {
    const scene = openPlayers();
    await scene.getNode('Player').call('play_backwards', 'jump');
    expect(playbackOf(scene, 'Player')).toMatchObject({
      animation: 'jump',
      isPlaying: true,
      playhead: 0.5,
      speed: -1,
    });
  });

  it('sets the playhead to the end again after a backwards play ended at the start', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play_backwards', 'jump');
    end(scene, 'Player', 0);
    await player.call('play_backwards');
    expect(playbackOf(scene, 'Player')).toMatchObject({ isPlaying: true, playhead: 0.5 });
  });

  it('plays forward from where a backwards play ended', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play_backwards', 'jump');
    draw(scene, 'Player', 0.2);
    await player.call('pause');
    await player.call('play', 'jump');
    expect(playbackOf(scene, 'Player')).toMatchObject({ isPlaying: true, playhead: 0.2, speed: 1 });
  });
});

describe('AnimationPlayer blend', () => {
  function warnings() {
    return vi.spyOn(logger, 'warn').mockImplementation(() => {});
  }

  it('switches at once and warns for a custom_blend', async () => {
    const warn = warnings();
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play', 'walk');
    await player.call('play', 'jump', 0.5);
    expect(playbackOf(scene, 'Player')).toMatchObject({ animation: 'jump', playhead: 0 });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('#1225'));
  });

  it('warns for a blend the blend_times of the pair set', async () => {
    const warn = warnings();
    const player = openPlayers().getNode('Blending');
    await player.call('play', 'walk');
    await player.call('play', 'jump');
    expect(warn).toHaveBeenCalledOnce();
  });

  it('warns once for a pair the player blends again', async () => {
    const warn = warnings();
    const player = openPlayers().getNode('Blending');
    await player.call('play', 'walk');
    await player.call('play', 'jump');
    await player.call('play', 'walk');
    await player.call('play', 'jump');
    expect(warn).toHaveBeenCalledOnce();
  });

  it('warns for the playback_default_blend_time', async () => {
    const warn = warnings();
    const player = openPlayers().getNode('DefaultBlend');
    await player.call('play', 'walk');
    await player.call('play', 'jump');
    expect(warn).toHaveBeenCalledOnce();
  });

  it('blends nothing on the first play or after a stop', async () => {
    const warn = warnings();
    const player = openPlayers().getNode('DefaultBlend');
    await player.call('play', 'walk');
    await player.call('stop');
    await player.call('play', 'jump');
    expect(warn).not.toHaveBeenCalled();
  });

  it('blends nothing for a custom_blend of zero, over the default', async () => {
    const warn = warnings();
    const player = openPlayers().getNode('DefaultBlend');
    await player.call('play', 'walk');
    await player.call('play', 'jump', 0);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('AnimationPlayer pause and stop', () => {
  it('holds where the view drew on pause and resumes from it', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play', 'walk');
    draw(scene, 'Player', 0.4);
    await player.call('pause');
    expect(await player.call('is_playing')).toBe(false);
    expect(textOf(await player.get('current_animation'))).toBe('&""');
    expect(playbackOf(scene, 'Player')).toMatchObject({ isPlaying: false, playhead: 0.4 });
    await player.call('play');
    expect(playbackOf(scene, 'Player')).toMatchObject({ isPlaying: true, playhead: 0.4 });
  });

  it('returns the playhead to the start on stop, and keeps the pose with keep_state', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play', 'walk');
    await player.call('stop');
    expect(playbackOf(scene, 'Player')).toMatchObject({ isPlaying: false, playhead: 0, keptPose: null });
    await player.call('play', 'walk');
    await player.call('stop', true);
    expect(playbackOf(scene, 'Player')).toMatchObject({ playhead: 0, keptPose: 0 });
  });

  it('keeps the first kept pose through a second stop with keep_state', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play', 'walk');
    draw(scene, 'Player', 0.4);
    await player.call('stop', true);
    await player.call('stop', true);
    expect(playbackOf(scene, 'Player')).toMatchObject({ playhead: 0, keptPose: 0.4 });
  });

  it.each([
    ['pause', []],
    ['stop', [true]],
  ] as const)('draws no pose on a %s, also of a player that is held', async (method, args) => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play', 'walk');
    draw(scene, 'Player', 0.4);
    const { poseSeek } = playbackOf(scene, 'Player')!;
    for (let call = 0; call < 2; call++) {
      await player.call(method, ...args);
      expect(playbackOf(scene, 'Player')).toMatchObject({ poseSeek, isPlaying: false });
    }
  });

  it('counts no seek on a pause of a player that is held', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play', 'walk');
    await player.call('pause');
    const { seeks } = playbackOf(scene, 'Player')!;
    await player.call('pause');
    expect(playbackOf(scene, 'Player')!.seeks).toBe(seeks);
  });

  it('plays from the start after a stop with keep_state of a player that is held', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play', 'walk');
    draw(scene, 'Player', 0.4);
    await player.call('pause');
    await player.call('stop', true);
    expect(playbackOf(scene, 'Player')).toMatchObject({ playhead: 0, keptPose: 0.4 });
    await player.call('play');
    expect(playbackOf(scene, 'Player')).toMatchObject({ isPlaying: true, playhead: 0 });
  });
});

describe('AnimationPlayer advance', () => {
  it('moves the playhead by the delta at the speed of the play', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play', 'walk', -1, 2);
    await player.call('advance', 0.25);
    expect(playbackOf(scene, 'Player')).toMatchObject({ isPlaying: true, playhead: 0.5 });
  });

  it('moves a paused player, which stays paused', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play', 'walk');
    await player.call('pause');
    await player.call('advance', 0.25);
    expect(playbackOf(scene, 'Player')).toMatchObject({ isPlaying: false, playhead: 0.25 });
  });

  it('ends a play that reaches the end of a clip that does not loop', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play_backwards', 'jump');
    await player.call('advance', 1);
    expect(playbackOf(scene, 'Player')).toMatchObject({ isPlaying: false, playhead: 0 });
  });

  it('keeps the end a play from the end set, for a delta of zero', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Player');
    await player.call('play_backwards', 'jump');
    await player.call('advance', 0);
    expect(playbackOf(scene, 'Player')).toMatchObject({ isPlaying: true, playhead: 0.5 });
  });

  it('runs a ping-pong the way the view drew it after a turn', async () => {
    const scene = openPlayers();
    const player = scene.getNode('Bouncing');
    await player.call('play', 'walk');
    draw(scene, 'Bouncing', 0.8, true);
    await player.call('advance', 0.25);
    expect(playbackOf(scene, 'Bouncing')!.playhead).toBeCloseTo(0.55);
  });

  it('moves nothing with no current animation', async () => {
    const scene = openPlayers();
    await scene.getNode('Player').call('advance', 0.5);
    expect(playbackOf(scene, 'Player')).toBeNull();
  });
});

describe('AnimationPlayer position', () => {
  async function playing(scene: Scene) {
    const player = scene.getNode('Player');
    await player.call('play', 'walk');
    return player;
  }

  it('reads the clip time the view drew', async () => {
    const scene = openPlayers();
    const player = await playing(scene);
    draw(scene, 'Player', 0.75);
    expect(await player.get('current_animation_position')).toBe(0.75);
    expect(await player.call('get_current_animation_position')).toBe(0.75);
  });

  it('reads where the last call set the playhead, before a view drew it', async () => {
    const scene = openPlayers();
    await scene.getNode('Player').call('play_backwards', 'walk');
    expect(await scene.getNode('Player').get('current_animation_position')).toBe(1);
  });

  it('reads the length of the current animation', async () => {
    const scene = openPlayers();
    const player = await playing(scene);
    expect(await player.get('current_animation_length')).toBe(1);
  });

  it('reads a length below the least an animation holds as that least', async () => {
    const player = openPlayers(PLAYERS.replace('length = 0.5', 'length = 0.0')).getNode('Player');
    await player.call('play', 'jump');
    expect(await player.get('current_animation_length')).toBe(0.001);
  });

  it("throws Godot's error with no current animation", async () => {
    const scene = openPlayers();
    const player = await playing(scene);
    await player.call('stop');
    await expect(player.call('get_current_animation_position')).rejects.toThrow(
      'AnimationPlayer has no current animation.'
    );
  });

  it('reads the autoplay animation at its start before any call', async () => {
    const scene = openPlayers();
    expect(await scene.getNode('Auto').get('current_animation_position')).toBe(0);
  });
});

describe('the ready of a running view', () => {
  async function ready(scene: Scene, path: string) {
    await scene.readyPlayback(livePathOf(scene.getNode(path).path));
  }

  it("plays an AnimationPlayer's autoplay animation from its start", async () => {
    const scene = openPlayers();
    await ready(scene, 'Auto');
    expect(playbackOf(scene, 'Auto')).toMatchObject({ animation: 'walk', isPlaying: true, playhead: 0 });
  });

  it('plays nothing on a player with no autoplay', async () => {
    const scene = openPlayers();
    await ready(scene, 'Player');
    expect(playbackOf(scene, 'Player')).toBeNull();
  });

  it('keeps the playback a call left before the view mounted', async () => {
    const scene = openPlayers();
    await scene.getNode('Auto').call('stop');
    await ready(scene, 'Auto');
    expect(playbackOf(scene, 'Auto')).toMatchObject({ isPlaying: false });
  });
});
