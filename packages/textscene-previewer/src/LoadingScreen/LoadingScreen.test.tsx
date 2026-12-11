import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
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

  it('covers the view before the view first reports', () => {
    render(<LoadingScreen status={null} scene={scene} />);

    expect(loadingScreen()).not.toBeNull();
  });

  it('leaves once the view has loaded', () => {
    render(<LoadingScreen status={statusLoading(null)} scene={scene} />);

    expect(loadingScreen()).toBeNull();
  });

  it("shows the project's splash image, read through the scene's files", async () => {
    render(<LoadingScreen status={statusLoading({ ...SPLASH, image: 'res://splash.png' })} scene={scene} />);

    await waitFor(() => expect(screen.getByRole('img', { name: 'Boot splash' })).toBeDefined());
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

    expect(loadingScreen()?.textContent).toBe('Drawing the first frame');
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
