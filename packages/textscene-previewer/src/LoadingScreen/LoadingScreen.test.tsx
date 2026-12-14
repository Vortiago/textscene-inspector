import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { openScene, type BootSplash, type ViewStatus } from '@textscene/renderer';
import { LoadingScreen } from './LoadingScreen';

const SPLASH: BootSplash = {
  color: { r: 0, g: 0.5, b: 1, a: 1 },
  image: null,
  stretchMode: 'KEEP',
  usesFilter: true,
};

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;

const failingScene = openScene({
  source: '[gd_scene format=3]\n[node name="Root" type="Node2D"]\n',
  provider: { loadResource: () => Promise.reject(new Error('permission denied')) },
});

const scene = openScene({
  source: '[gd_scene format=3]\n[node name="Root" type="Node2D"]\n',
  provider: { loadResource: async (path) => (path === 'res://splash.png' ? PNG_BYTES : null) },
});

const NO_WORK: ViewStatus['pending'] = { resources: 0, textures: 0, fonts: 0, modules: 0 };

function statusLoading(splash: BootSplash | null, pending = NO_WORK): ViewStatus {
  return { loading: splash && { splash }, pending } as ViewStatus;
}

const loadingScreen = () => screen.queryByTestId('loading-screen');

describe('<LoadingScreen>', () => {
  it('covers the view in the boot splash colour while the view loads', () => {
    render(<LoadingScreen status={statusLoading(SPLASH)} scene={scene} />);

    expect(loadingScreen()?.style.backgroundColor).toBe('rgba(0, 128, 255, 1)');
  });

  it.each([
    [{ r: 1, g: 1, b: 1, a: 1 }, 'black'],
    [{ r: 0.14, g: 0.14, b: 0.14, a: 1 }, 'white'],
    [{ r: 0, g: 1, b: 0, a: 1 }, 'black'],
    [{ r: 0, g: 0, b: 1, a: 1 }, 'white'],
  ] as const)('keeps the label legible against the project colour %j', (color, ink) => {
    render(<LoadingScreen status={statusLoading({ ...SPLASH, color })} scene={scene} />);
    expect(loadingScreen()?.style.color).toBe(ink);
  });

  it('names the stage before the view first reports, even for an unnamed scene', () => {
    render(<LoadingScreen status={null} scene={scene} />);

    expect(screen.getByRole('status', { name: 'Loading scene' }).textContent).toBe('Preparing preview');
  });

  it('keeps the file name in place as new work arrives, then removes the screen on settle', () => {
    const file = 'res://levels/city/市場 & stations.tscn';
    const open = (status: ViewStatus | null) => <LoadingScreen scene={scene} file={file} status={status} />;
    const { rerender } = render(open(null));
    const name = screen.getByText('市場 & stations.tscn');
    expect(loadingScreen()?.textContent).not.toContain('levels');
    for (const [count, message] of [
      [1, 'Loading 1 file'],
      [4, 'Loading 4 files'],
      [0, 'Drawing the first frame'],
    ] as const) {
      rerender(open(statusLoading(SPLASH, { ...NO_WORK, resources: count })));
      expect(loadingScreen()?.contains(name)).toBe(true);
      expect(loadingScreen()?.textContent).toContain(message);
    }
    rerender(open(statusLoading(null)));
    expect(loadingScreen()).toBeNull();
  });

  it('leaves once the view has loaded', () => {
    render(<LoadingScreen status={statusLoading(null)} scene={scene} />);

    expect(loadingScreen()).toBeNull();
  });

  it("shows the project's splash image, read through the scene's files", async () => {
    render(<LoadingScreen status={statusLoading({ ...SPLASH, image: 'res://splash.png' })} scene={scene} />);

    await waitFor(() => expect(screen.getByRole('img', { name: 'Boot splash' })).toBeDefined());
  });

  it('keeps the status when the splash bytes cannot be decoded', async () => {
    render(<LoadingScreen status={statusLoading({ ...SPLASH, image: 'res://splash.png' })} scene={scene} />);
    const image = await screen.findByRole('img', { name: 'Boot splash' });
    fireEvent.error(image);
    expect(image.hidden).toBe(true);
    expect(screen.getByRole('status').textContent).toContain('Drawing the first frame');
  });

  it('counts the files still loading', () => {
    render(
      <LoadingScreen
        status={statusLoading(SPLASH, { ...NO_WORK, resources: 2, textures: 1 })}
        scene={scene}
      />
    );

    expect(loadingScreen()?.textContent).toBe('Loading 3 files');
  });

  it('says it draws the first frame once no file loads', () => {
    render(<LoadingScreen status={statusLoading(SPLASH)} scene={scene} />);

    expect(screen.getByText('Drawing the first frame')).toBeDefined();
    expect(screen.getByText('Compiling shaders can take a while on first load.')).toBeDefined();
  });

  it('explains software rendering only while waiting for the first frame on a software device', () => {
    const software = { ...statusLoading(SPLASH), isSoftwareRendering: true };
    const { rerender } = render(<LoadingScreen status={software} scene={scene} />);
    expect(screen.getByText(/with software rendering/)).toBeDefined();
    rerender(<LoadingScreen status={{ ...software, pending: { ...NO_WORK, resources: 1 } }} scene={scene} />);
    expect(screen.queryByText(/Compiling shaders/)).toBeNull();
    rerender(<LoadingScreen status={{ ...software, loading: null }} scene={scene} />);
    expect(loadingScreen()).toBeNull();
  });

  it('identifies worker texture work even when no file is in flight', () => {
    render(<LoadingScreen status={statusLoading(SPLASH, { ...NO_WORK, textures: 1 })} scene={scene} />);

    expect(loadingScreen()?.textContent).toBe('Preparing 1 texture');
  });

  it('names pending fonts separately when only fonts remain', () => {
    render(<LoadingScreen status={statusLoading(SPLASH, { ...NO_WORK, fonts: 2 })} scene={scene} />);
    expect(loadingScreen()?.textContent).toBe('Loading 2 fonts');
  });

  it('shows no image for a path the files lack (edge case)', async () => {
    render(<LoadingScreen status={statusLoading({ ...SPLASH, image: 'res://gone.png' })} scene={scene} />);

    await Promise.resolve();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('shows no image when the files fail to read the splash (error case)', async () => {
    render(
      <LoadingScreen status={statusLoading({ ...SPLASH, image: 'res://splash.png' })} scene={failingScene} />
    );

    await new Promise((resolve) => setTimeout(resolve));
    expect(screen.queryByRole('img')).toBeNull();
    expect(loadingScreen()).not.toBeNull();
  });
});
