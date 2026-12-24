/**
 * The **Project settings** seam: a missing `res://project.godot` is an ordinary
 * outcome, as in Godot's `ThemeDB::initialize_theme_noproject()`, and never
 * reaches the Missing Resources panel.
 */
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FileEventBus } from '../../resources/FileEventBus';
import { ResourceLoader } from '../../resources/ResourceLoader';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import type { ResourceProvider } from '../../resources/ResourceProvider';
import { PROJECT_FILE_PATH } from '../../godot/project/project.js';
import { OVERRIDE_FILE_PATH } from '../../godot/project/overrideFiles.js';
import { createPendingProbe } from '../../resources/testing/pendingProbe';
import { GameSettingsProvider, ProjectSettingsProvider, useProjectSettings } from './ProjectSettingsContext';
import { HierarchyProvider } from './HierarchyContext';
import { openScene } from '../../scene/openScene';

function Probe() {
  const { themeScale, settings } = useProjectSettings();
  return (
    <>
      <span data-testid="scale">{themeScale}</span>
      <span data-testid="name">{settings?.['application/config/name'] ?? 'none'}</span>
    </>
  );
}

/** A provider that serves only the paths in `files`. Anything else is a miss. */
function fakeProvider(files: Record<string, string>): ResourceProvider & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async loadResource(path: string) {
      calls.push(path);
      const content = files[path];
      if (content === undefined) throw new Error(`Resource not found: ${path}`);
      return content;
    },
  };
}

function mountWith(provider: ResourceProvider) {
  const bus = new FileEventBus(provider);
  const loader = new ResourceLoader(bus);
  loader.setProvider(provider);
  return render(
    <ResourceLoaderProvider loader={loader}>
      <ProjectSettingsProvider>
        <Probe />
      </ProjectSettingsProvider>
    </ResourceLoaderProvider>
  );
}

const DEMO_PROJECT = `config_version=5

[application]

config/name="GUI in 3D"

[gui]

theme/default_theme_scale=2.0
`;

describe('ProjectSettingsProvider', () => {
  it('reads gui/theme/default_theme_scale from res://project.godot', async () => {
    mountWith(fakeProvider({ [PROJECT_FILE_PATH]: DEMO_PROJECT }));
    await waitFor(() => expect(screen.getByTestId('scale').textContent).toBe('2'));
    expect(screen.getByTestId('name').textContent).toBe('GUI in 3D');
  });

  it('asks for no override file, which the editor does not load', async () => {
    const provider = fakeProvider({
      [PROJECT_FILE_PATH]: DEMO_PROJECT,
      [OVERRIDE_FILE_PATH]: '[gui]\ntheme/default_theme_scale=4.0\n',
    });
    mountWith(provider);
    await waitFor(() => expect(screen.getByTestId('scale').textContent).toBe('2'));
    expect(provider.calls).toEqual([PROJECT_FILE_PATH]);
  });

  it('stays at 1.0 when the project has no such key', async () => {
    mountWith(fakeProvider({ [PROJECT_FILE_PATH]: '[application]\n\nconfig/name="Plain"\n' }));
    await waitFor(() => expect(screen.getByTestId('name').textContent).toBe('Plain'));
    expect(screen.getByTestId('scale').textContent).toBe('1');
  });

  it('treats an absent project.godot as ordinary, at Godot’s defaults', async () => {
    // Most fixtures are loose scenes with no project around them.
    const provider = fakeProvider({});
    mountWith(provider);
    await waitFor(() => expect(provider.calls).toContain(PROJECT_FILE_PATH));
    expect(screen.getByTestId('scale').textContent).toBe('1');
    expect(screen.getByTestId('name').textContent).toBe('none');
  });

  it('never routes the lookup through the failure path that feeds Missing Resources', async () => {
    const provider = fakeProvider({});
    const bus = new FileEventBus(provider);
    const failed = vi.fn();
    bus.on('failed', failed);
    const loader = new ResourceLoader(bus);
    loader.setProvider(provider);

    render(
      <ResourceLoaderProvider loader={loader}>
        <ProjectSettingsProvider>
          <Probe />
        </ProjectSettingsProvider>
      </ResourceLoaderProvider>
    );

    await waitFor(() => expect(provider.calls).toContain(PROJECT_FILE_PATH));
    expect(failed).not.toHaveBeenCalled();
  });

  it('falls back to Godot’s defaults when the file is not a project.godot', async () => {
    mountWith(fakeProvider({ [PROJECT_FILE_PATH]: 'not an ini file at all' }));
    await waitFor(() => expect(screen.getByTestId('scale').textContent).toBe('1'));
  });

  it('reads the project again under a new loader, as a corpus crossing brings', async () => {
    const loaderOver = (provider: ReturnType<typeof fakeProvider>) => {
      const loader = new ResourceLoader(new FileEventBus(provider));
      loader.setProvider(provider);
      return loader;
    };
    const tree = (loader: ResourceLoader) => (
      <ResourceLoaderProvider loader={loader}>
        <ProjectSettingsProvider>
          <Probe />
        </ProjectSettingsProvider>
      </ResourceLoaderProvider>
    );
    const outgoing = fakeProvider({ [PROJECT_FILE_PATH]: DEMO_PROJECT });
    const { rerender } = render(tree(loaderOver(outgoing)));
    await waitFor(() => expect(screen.getByTestId('scale').textContent).toBe('2'));

    const incoming = fakeProvider({});
    rerender(tree(loaderOver(incoming)));
    await waitFor(() => expect(screen.getByTestId('scale').textContent).toBe('1'));
    expect(incoming.calls).toContain(PROJECT_FILE_PATH);
  });

  it('reads the project again for a new scene under the same loader, as a moved resource root brings', async () => {
    const files: Record<string, string> = { [PROJECT_FILE_PATH]: DEMO_PROJECT };
    const provider = fakeProvider(files);
    const loader = new ResourceLoader(new FileEventBus(provider));
    loader.setProvider(provider);
    const tree = (scene: ReturnType<typeof openScene>) => (
      <ResourceLoaderProvider loader={loader}>
        <HierarchyProvider value={{ sceneGraph: null, panelId: 'p', scene }}>
          <ProjectSettingsProvider>
            <Probe />
          </ProjectSettingsProvider>
        </HierarchyProvider>
      </ResourceLoaderProvider>
    );
    const { rerender } = render(tree(openScene({ source: '', provider })));
    await waitFor(() => expect(screen.getByTestId('scale').textContent).toBe('2'));

    delete files[PROJECT_FILE_PATH];
    rerender(tree(openScene({ source: '', provider })));

    await waitFor(() => expect(screen.getByTestId('scale').textContent).toBe('1'));
  });

  describe('when res://project.godot changes on disk', () => {
    function mountChanging(files: Record<string, string>) {
      const provider = fakeProvider(files);
      const bus = new FileEventBus(provider);
      const loader = new ResourceLoader(bus);
      loader.setProvider(provider);
      const seenScales: string[] = [];
      function ScaleLog() {
        seenScales.push(String(useProjectSettings().themeScale));
        return null;
      }
      render(
        <ResourceLoaderProvider loader={loader}>
          <ProjectSettingsProvider>
            <Probe />
            <ScaleLog />
          </ProjectSettingsProvider>
        </ResourceLoaderProvider>
      );
      return { provider, bus, seenScales };
    }

    it('reads the file again and shows the new settings', async () => {
      const files = { [PROJECT_FILE_PATH]: DEMO_PROJECT };
      const { bus } = mountChanging(files);
      await waitFor(() => expect(screen.getByTestId('scale').textContent).toBe('2'));

      files[PROJECT_FILE_PATH] = DEMO_PROJECT.replace('2.0', '3.0');
      bus.invalidate(PROJECT_FILE_PATH);

      await waitFor(() => expect(screen.getByTestId('scale').textContent).toBe('3'));
    });

    it('keeps the old settings until the new ones arrive, never flashing the default', async () => {
      const files = { [PROJECT_FILE_PATH]: DEMO_PROJECT };
      const { bus, seenScales } = mountChanging(files);
      await waitFor(() => expect(screen.getByTestId('scale').textContent).toBe('2'));
      const firstLoaded = seenScales.indexOf('2');

      files[PROJECT_FILE_PATH] = DEMO_PROJECT.replace('2.0', '3.0');
      bus.invalidate(PROJECT_FILE_PATH);
      await waitFor(() => expect(screen.getByTestId('scale').textContent).toBe('3'));

      expect(seenScales.slice(firstLoaded)).not.toContain('1');
    });

    it('falls back to Godot’s defaults when the file is removed', async () => {
      const files: Record<string, string> = { [PROJECT_FILE_PATH]: DEMO_PROJECT };
      const { bus } = mountChanging(files);
      await waitFor(() => expect(screen.getByTestId('scale').textContent).toBe('2'));

      delete files[PROJECT_FILE_PATH];
      bus.invalidate(PROJECT_FILE_PATH);

      await waitFor(() => expect(screen.getByTestId('scale').textContent).toBe('1'));
      expect(screen.getByTestId('name').textContent).toBe('none');
    });

    it('ignores a change to any other file', async () => {
      const { provider, bus } = mountChanging({ [PROJECT_FILE_PATH]: DEMO_PROJECT });
      await waitFor(() => expect(screen.getByTestId('scale').textContent).toBe('2'));

      bus.invalidate('res://icon.png');
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(provider.calls.filter((p) => p === PROJECT_FILE_PATH)).toHaveLength(1);
    });
  });

  it('is safe without a provider: no settings, scale 1.0', () => {
    render(<Probe />);
    expect(screen.getByTestId('scale').textContent).toBe('1');
    expect(screen.getByTestId('name').textContent).toBe('none');
  });
});

describe('GameSettingsProvider', () => {
  const OVERRIDE = '[gui]\ntheme/default_theme_scale=4.0\n';
  const NAMED = 'res://settings/game.txt';

  function mountGame(files: Record<string, string>, provider: ResourceProvider = fakeProvider(files)) {
    const bus = new FileEventBus(provider);
    const loader = new ResourceLoader(bus);
    loader.setProvider(provider);
    const pending = createPendingProbe();
    const seen: { scale: number; isSettled: boolean }[] = [];
    function Log() {
      const { themeScale, isSettled } = useProjectSettings();
      seen.push({ scale: themeScale, isSettled });
      return null;
    }
    const tree = (scene?: ReturnType<typeof openScene>) => (
      <ResourceLoaderProvider loader={loader}>
        <HierarchyProvider value={{ sceneGraph: null, panelId: 'p', scene }}>
          <ProjectSettingsProvider>
            <pending.Probe />
            <GameSettingsProvider>
              <Probe />
              <Log />
            </GameSettingsProvider>
          </ProjectSettingsProvider>
        </HierarchyProvider>
      </ResourceLoaderProvider>
    );
    return { bus, pending, seen, tree, ...render(tree()) };
  }

  const scaleBecomes = (scale: string) =>
    waitFor(() => expect(screen.getByTestId('scale').textContent).toBe(scale));

  it('puts override.cfg over the project, and keeps what it does not write', async () => {
    mountGame({ [PROJECT_FILE_PATH]: DEMO_PROJECT, [OVERRIDE_FILE_PATH]: OVERRIDE });
    await scaleBecomes('4');
    expect(screen.getByTestId('name').textContent).toBe('GUI in 3D');
  });

  it('gives the settings of the project itself where it has no override file', async () => {
    const { seen } = mountGame({ [PROJECT_FILE_PATH]: DEMO_PROJECT });
    await waitFor(() => expect(seen.at(-1)).toEqual({ scale: 2, isSettled: true }));
  });

  // project_settings.cpp:977
  it('gives the settings of the project itself where no game starts from its newer version', async () => {
    const newer = DEMO_PROJECT.replace('config_version=5', 'config_version=6');
    const { seen } = mountGame({ [PROJECT_FILE_PATH]: newer, [OVERRIDE_FILE_PATH]: OVERRIDE });
    await waitFor(() => expect(seen.at(-1)).toEqual({ scale: 2, isSettled: true }));
  });

  it('is unsettled, and a pending load of its view, until the override file lands', async () => {
    let land = (_: string) => {};
    const override = new Promise<string>((resolve) => (land = resolve));
    const { pending, seen } = mountGame(
      {},
      { loadResource: async (path) => (path === PROJECT_FILE_PATH ? DEMO_PROJECT : override) }
    );
    await scaleBecomes('2');
    expect(pending.pending()).toBe(1);
    expect(seen.at(-1)).toEqual({ scale: 2, isSettled: false });

    land(OVERRIDE);
    await scaleBecomes('4');
    await waitFor(() => expect(pending.pending()).toBe(0));
    expect(seen.at(-1)).toEqual({ scale: 4, isSettled: true });
  });

  it('reads an override file again when it changes, and shows no other scale before', async () => {
    const files = { [PROJECT_FILE_PATH]: DEMO_PROJECT, [OVERRIDE_FILE_PATH]: OVERRIDE };
    const { bus, seen } = mountGame(files);
    await scaleBecomes('4');
    const change = seen.length;

    files[OVERRIDE_FILE_PATH] = OVERRIDE.replace('4.0', '5.0');
    bus.invalidate(OVERRIDE_FILE_PATH);
    await scaleBecomes('5');
    expect(seen.slice(change).map(({ scale }) => scale)).not.toContain(2);
  });

  it('reads the named file again when it changes, a file under any name', async () => {
    const project = DEMO_PROJECT.replace(
      '[application]\n',
      `[application]\nconfig/project_settings_override="${NAMED}"\n`
    );
    const files: Record<string, string> = { [PROJECT_FILE_PATH]: project };
    const { bus } = mountGame(files);
    await scaleBecomes('2');

    files[NAMED] = OVERRIDE;
    bus.invalidate(NAMED);
    await scaleBecomes('4');
  });

  it('gives the settings of the project again once the override file is removed', async () => {
    const files: Record<string, string> = {
      [PROJECT_FILE_PATH]: DEMO_PROJECT,
      [OVERRIDE_FILE_PATH]: OVERRIDE,
    };
    const { bus } = mountGame(files);
    await scaleBecomes('4');

    delete files[OVERRIDE_FILE_PATH];
    bus.invalidate(OVERRIDE_FILE_PATH);
    await scaleBecomes('2');
  });

  it('reads the override files of the project of a new scene', async () => {
    const files: Record<string, string> = {
      [PROJECT_FILE_PATH]: DEMO_PROJECT,
      [OVERRIDE_FILE_PATH]: OVERRIDE,
    };
    const { bus, rerender, tree } = mountGame(files);
    await scaleBecomes('4');

    delete files[OVERRIDE_FILE_PATH];
    bus.clearCache(OVERRIDE_FILE_PATH);
    rerender(tree(openScene({ source: '', provider: fakeProvider(files) })));
    await scaleBecomes('2');
  });

  it('is safe without a provider', () => {
    render(
      <GameSettingsProvider>
        <Probe />
      </GameSettingsProvider>
    );
    expect(screen.getByTestId('scale').textContent).toBe('1');
  });
});
