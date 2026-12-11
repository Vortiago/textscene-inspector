import { expect, it, vi } from 'vitest';
import { setup } from './animatedTexture.testkit';

it('retains the frame sources across a same-task handover and tears down on the final release', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const { players, player, red, gl } = setup();
    const notice = vi.fn();
    const stop = players.mounted.subscribe(notice);
    const release = players.retain(player);
    const wake = vi.fn();
    players.draw(gl, 0, true, wake);
    release();
    const replacement = players.retain(players.player(player.source), { drawBase: false });
    await Promise.resolve();
    expect(players.mounted.get()).toEqual([player]);
    expect(player.getImage()).toBe(red.rid);
    expect(notice).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(251);
    expect(wake).toHaveBeenCalledOnce();
    players.draw(gl, 0, true, wake);
    replacement();
    await Promise.resolve();
    expect(players.mounted.get()).toEqual([]);
    expect(player.getImage()).toBeNull();
    expect(notice).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    stop();
  } finally {
    vi.useRealTimers();
  }
});
