import { describe, expect, it } from 'vitest';
import { cpuOnlyRenderer } from '../../r3f/frameProfile/frameProfile.testkit.js';
import { PassView } from '../../testing/spatialPass.testkit.js';
import { registerNodesHandler } from './nodeObject.js';
import { nextScenePass, scenePassesOf, spatialBlockPacks } from './scenePass.js';

describe('scene passes on a renderer', () => {
  it('packs again for the same view after an explicit pass boundary', () => {
    const renderer = cpuOnlyRenderer();
    const view = new PassView();
    registerNodesHandler(renderer, view.handler);
    const surface = view.surface();
    const passes = scenePassesOf(view.frame);
    view.render(() => {
      const first = view.draw(surface);
      const count = spatialBlockPacks(renderer);
      expect(count).toBeGreaterThan(0);
      expect(view.draw(surface)).toBe(first);
      expect(spatialBlockPacks(renderer)).toBe(count);

      nextScenePass(renderer);
      expect(passes.current()?.active).toBeNull();
      const second = view.draw(surface);
      expect(second).not.toBe(first);
      expect(second.words).toEqual(first.words);
      expect(spatialBlockPacks(renderer)).toBe(count * 2);
    });
    expect(passes.current()).toBeNull();
  });

  it('ignores a boundary on a renderer that has no nodes handler', () => {
    const pending = cpuOnlyRenderer();
    const view = new PassView();
    const surface = view.surface();
    view.render(() => {
      const first = view.draw(surface);
      const active = scenePassesOf(view.frame).current()?.active;
      expect(active).toBeTruthy();
      nextScenePass(pending);
      expect(spatialBlockPacks(pending)).toBe(0);
      expect(scenePassesOf(view.frame).current()?.active).toBe(active);
      expect(view.draw(surface)).toBe(first);
    });
  });

  it('restores the parent after a nested draw fails and counts the work of both views', () => {
    const renderer = cpuOnlyRenderer();
    const view = new PassView();
    registerNodesHandler(renderer, view.handler);
    const surface = view.surface();
    view.render(() => {
      const outer = view.draw(surface);
      const count = spatialBlockPacks(renderer);
      const parent = scenePassesOf(view.frame).current()?.active;
      expect(parent).toBeTruthy();
      expect(() =>
        view.render(() => {
          view.draw(surface);
          nextScenePass(renderer);
          throw new Error('aborted view');
        })
      ).toThrow('aborted view');
      expect(scenePassesOf(view.frame).current()?.active).toBe(parent);
      expect(view.draw(surface)).toBe(outer);
      expect(spatialBlockPacks(renderer)).toBe(count * 2);
    });
  });
});
