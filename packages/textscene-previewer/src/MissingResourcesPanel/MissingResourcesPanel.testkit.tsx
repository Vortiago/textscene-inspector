import { render, screen } from '@testing-library/react';
import { vi, type Mock } from 'vitest';
import { openScene, TscnCanvas, type Scene, type ResourceProvider } from '@textscene/renderer';
import { MissingResourcesPanel, type MissingResourcesPanelProps } from './MissingResourcesPanel';
import { useResourceRows } from './resourceRows';

export const MAIN = 'res://main.tscn';

/** A provider that answers the files `files` holds now, and loads again a file it announces as changed. */
export function filesOf(files: Record<string, string | ArrayBuffer>): ResourceProvider & {
  changed(path: string): void;
} {
  const watchers = new Set<(path: string) => void>();
  return {
    loadResource: async (path) => files[path] ?? null,
    watch(listener) {
      watchers.add(listener);
      return () => watchers.delete(listener);
    },
    changed: (path) => watchers.forEach((listener) => listener(path)),
  };
}

/** A scene whose root reads each path through a Sprite2D's texture. */
export function sceneReading(paths: readonly string[]): string {
  const exts = paths.map((path, index) => `[ext_resource type="Texture2D" path="${path}" id="${index}"]`);
  const sprites = paths.map(
    (_, index) => `[node name="S${index}" type="Sprite2D" parent="."]\ntexture = ExtResource("${index}")`
  );
  return ['[gd_scene format=3]', ...exts, '[node name="Main" type="Node2D"]', ...sprites].join('\n\n') + '\n';
}

interface MountedPanel {
  scene: Scene;
  panel: HTMLElement;
  onUpload: Mock<MissingResourcesPanelProps['onUpload']>;
  onRemove: Mock<MissingResourcesPanelProps['onRemove']>;
}

/** The panel over a scene of `source`, with the view mounted: only a mounted view watches the provider. */
export async function mountPanel(source: string, provider: ResourceProvider): Promise<MountedPanel> {
  const scene = openScene({ source, provider, rootScenePath: MAIN });
  const onUpload = vi.fn<MissingResourcesPanelProps['onUpload']>();
  const onRemove = vi.fn<MissingResourcesPanelProps['onRemove']>();
  render(
    <>
      <TscnCanvas scene={scene} mode="2D" />
      <PanelWithRows scene={scene} onUpload={onUpload} onRemove={onRemove} />
    </>
  );
  const panel = await screen.findByTestId('missing-resources-panel');
  return { scene, panel, onUpload, onRemove };
}

/** The panel over the rows the shell keeps of `scene`. */
function PanelWithRows({ scene, ...props }: Omit<MissingResourcesPanelProps, 'rows'> & { scene: Scene }) {
  return <MissingResourcesPanel rows={useResourceRows(scene)} {...props} />;
}
