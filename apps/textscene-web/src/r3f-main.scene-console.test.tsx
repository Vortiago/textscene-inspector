import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { recordFrames } from '@textscene/core';
import { configureJobWorkers, variant } from '@textscene/renderer';
import { R3FApp } from './r3f-main';

const LEVEL = `[gd_scene load_steps=1 format=3]

[node name="Level" type="Node3D"]

[node name="Box" type="Node3D" parent="."]
`;

beforeEach(() => {
  try {
    globalThis.localStorage.removeItem('tscn-web-r3f-fixture');
  } catch {
    // happy-dom can throw here, and clearing storage is optional.
  }
  window.history.replaceState(null, '', '/');
  globalThis.fetch = vi
    .fn()
    .mockResolvedValue({ ok: true, text: () => Promise.resolve(LEVEL) } as unknown as Response);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.removeItem('tsi.recordJobs');
  sessionStorage.removeItem('tsi.jobWidth');
  delete window.textscene;
});

describe('<R3FApp> scene console', () => {
  it.each(['true', ' true '])('records an empty opening when this tab opts in with %j', async (value) => {
    sessionStorage.setItem('tsi.recordJobs', value);
    render(<R3FApp />);
    await waitFor(() => expect(window.textscene?.scene.jobs()).toMatchObject({ version: 1, jobs: [] }));
  });

  it.each([
    ['2', 2],
    ['0', 'auto'],
    ['42', 'auto'],
    ['[4]', 'auto'],
  ])('uses only a bounded session job width for %s', async (raw, expected) => {
    sessionStorage.setItem('tsi.recordJobs', 'true');
    sessionStorage.setItem('tsi.jobWidth', String(raw));
    try {
      render(<R3FApp />);
      await waitFor(() => expect(window.textscene?.scene.jobs()?.policy.requested).toBe(expected));
    } finally {
      configureJobWorkers('auto');
    }
  });

  it.each(['false', 'tru', '"true"', '1', '[true]'])('opens with recording off for %j', async (value) => {
    sessionStorage.setItem('tsi.recordJobs', value);
    render(<R3FApp />);
    await screen.findByText('Level');
    expect(window.textscene?.scene.jobs()).toBeNull();
  });

  it('opens with recording off if session storage refuses access', async () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new DOMException('Disabled');
      },
    });
    render(<R3FApp />);
    await waitFor(() => expect(window.textscene?.scene.jobs()).toBeNull());
  });

  it('replaces and clears a nested dependency, notifying its consumers on each upload', async () => {
    const app = render(<R3FApp />);
    await waitFor(() => expect(screen.queryByText('Level')).toBeTruthy());
    const { scene, uploadResource } = window.textscene!;
    const path = 'res://assets/nested/field.tres';
    const listener = vi.fn();
    const stop = scene.provider.watch!(listener);
    for (const value of ['one', 'two']) {
      act(() => uploadResource(path, new File([value], 'field.tres')));
      expect(await scene.provider.loadResource(path, 'Resource')).toBe(value);
    }
    act(() => uploadResource(path, null));
    expect(listener.mock.calls).toEqual([[path], [path], [path]]);
    stop();
    app.unmount();
    expect(window.textscene).toBeUndefined();
    expect(() => uploadResource(path, null)).toThrow(/active scene/);
  });

  it('refuses a scene replacement, noncanonical or escaping path, and non-File uploads', async () => {
    render(<R3FApp />);
    await waitFor(() => expect(screen.queryByText('Level')).toBeTruthy());
    const { scene, uploadResource } = window.textscene!;
    for (const path of [
      scene.rootScenePath,
      'res://',
      'res://../p',
      'res://folder/../p',
      'file://outside',
      'res://a\0b',
    ]) {
      expect(() => uploadResource(path, null)).toThrow(/dependency/);
    }
    expect(() => uploadResource('res://a.tres', new Blob([]) as File)).toThrow(/File/);
  });

  it('puts the scene it shows on window.textscene, under the fixture’s res:// path', async () => {
    render(<R3FApp />);
    await waitFor(() => expect(screen.queryByText('Level')).toBeTruthy());

    expect(window.textscene?.scene.rootScenePath).toBe('res://unit-plane-mesh.tscn');
    expect(window.textscene?.variant).toBe(variant);
  });

  it("puts the frame recording on window.textscene, so a person reads the overlay's numbers as JSON", async () => {
    render(<R3FApp />);
    await waitFor(() => expect(window.textscene).toBeDefined());

    expect(window.textscene?.profile).toBe(recordFrames);
  });

  it('draws a host text set on that scene', async () => {
    render(<R3FApp />);
    await waitFor(() => expect(screen.queryByText('Level')).toBeTruthy());

    act(() => window.textscene!.scene.setSource(LEVEL.replace('"Level"', '"Arena"')));

    await waitFor(() => expect(screen.queryByText('Arena')).toBeTruthy());
  });

  it('selects the node the console hands it, and the tree marks its row', async () => {
    render(<R3FApp />);
    await waitFor(() => expect(screen.queryByText('Level')).toBeTruthy());

    act(() => window.textscene!.select(window.textscene!.scene.getNode('/root/Level/Box')));

    const row = document.querySelector('[data-node-path="Level/Box"] > [role="treeitem"]');
    expect(row?.getAttribute('aria-selected')).toBe('true');
  });
});
