import { Material } from 'three';
import { describe, expect, it } from 'vitest';
import { cpuOnlyRenderer, manualClock } from '../../r3f/frameProfile/frameProfile.testkit.js';
import { RenderResources } from '../../r3f/frameProfile/resources/renderResources.js';
import { nodeBuildHooksOf } from './nodeObject.js';

describe('the node build hooks of a renderer', () => {
  it('lets a handler installed before profiling see the session clock and its stop', () => {
    const renderer = cpuOnlyRenderer();
    const hooks = nodeBuildHooksOf(renderer);
    expect(hooks.observer).toBeNull();
    const { now, advance } = manualClock();
    const session = new RenderResources(renderer, now);
    advance(3);
    expect(hooks.observer!.now()).toBe(now());
    session.stop();
    expect(hooks.observer).toBeNull();
  });

  it('sends a build only to the session of the renderer that built it', () => {
    const renderer = cpuOnlyRenderer();
    const session = new RenderResources(renderer, performance.now.bind(performance));
    const other = new RenderResources(cpuOnlyRenderer(), performance.now.bind(performance));
    nodeBuildHooksOf(renderer).observer!.built('canvas', new Material(), 1);
    expect(session.snapshot().nodeBuilds).toHaveLength(1);
    expect(other.snapshot().nodeBuilds).toEqual([]);
    session.stop();
    other.stop();
  });

  it('keeps a restarted session attached when the old one stops twice', () => {
    const renderer = cpuOnlyRenderer();
    const hooks = nodeBuildHooksOf(renderer);
    const first = new RenderResources(renderer, performance.now.bind(performance));
    hooks.observer!.built('canvas', new Material(), 2);
    first.stop();
    const next = new RenderResources(renderer, performance.now.bind(performance));
    first.stop();
    expect(next.snapshot().nodeBuilds).toEqual([]);
    hooks.observer!.built('canvas', new Material(), 1);
    expect(next.snapshot().nodeBuilds[0]?.ms).toBe(1);
    next.stop();
  });
});
