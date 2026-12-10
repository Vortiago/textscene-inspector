import { expect, it, vi } from 'vitest';
import { setup } from './animatedTexture.testkit';

it('retains the frame sources across a same-task handover and tears down on the final release', async () => {
  const { players, player, red } = setup();
  const notice = vi.fn();
  const stop = players.mounted.subscribe(notice);
  const release = players.retain(player);
  release();
  const replacement = players.retain(players.player(player.source), { drawBase: false });
  await Promise.resolve();
  expect(players.mounted.get()).toEqual([player]);
  expect(player.getImage()).toBe(red.rid);
  expect(notice).toHaveBeenCalledTimes(1);
  replacement();
  await Promise.resolve();
  expect(players.mounted.get()).toEqual([]);
  expect(player.getImage()).toBeNull();
  expect(notice).toHaveBeenCalledTimes(2);
  stop();
});
