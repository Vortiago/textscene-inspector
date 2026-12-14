import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_QUALITY, type ViewQuality } from '@textscene/utils/viewShow';
import { QUALITY_STORAGE_KEY } from '../ViewportMode/quality';
import { SHOW_STORAGE_KEYS } from '../ViewportMode/ViewportModeContext';
import { openDisplayMenu } from '../ViewportToolbar/DisplayMenu.testkit';
import { TextShell } from './TscnPreviewShell.testkit';

vi.mock('@textscene/renderer', async (original) => ({
  ...(await original<typeof import('@textscene/renderer')>()),
  TscnCanvas: ({ quality, show }: { quality: ViewQuality; show: { fog: boolean } }) => (
    <div data-testid="view" data-quality={JSON.stringify(quality)} data-fog={String(show.fog)} />
  ),
}));

const SCENE = '[gd_scene format=3]\n[node name="Root" type="Node3D"]';
const shell = (content = SCENE) => <TextShell panelId="quality" content={content} />;
const view = () => screen.getByTestId('view');
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const toggle = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name }));
const open = () => click(/Preview quality/);

async function mount(content = SCENE) {
  const mounted = render(shell(content));
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  return mounted;
}

function quality(): ViewQuality {
  const settings = JSON.parse(view().dataset.quality!) as ViewQuality;
  expect(view().dataset.fog).toBe(String(settings.fog));
  return settings;
}

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('Preview quality in the live view', () => {
  it('starts at Scene defaults without storing a choice', async () => {
    await mount();
    open();
    expect(button('Scene defaults').getAttribute('aria-pressed')).toBe('true');
    expect(quality()).toEqual(DEFAULT_QUALITY);
    expect(window.localStorage.getItem(QUALITY_STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(SHOW_STORAGE_KEYS.fog)).toBeNull();
  });

  it('shows the preset changes, accepts an edit and restores defaults without replacing the view', async () => {
    const { rerender } = await mount();
    const canvas = view();
    open();
    click('Balanced');
    expect(quality()).toEqual({ ...DEFAULT_QUALITY, renderScale: 0.75, ssil: false, ssr: false, dof: false });
    expect(screen.getAllByRole('checkbox', { checked: false })).toHaveLength(3);
    click('Performance');
    expect(quality().renderScale).toBe(0.5);
    expect(screen.getAllByRole('checkbox', { checked: false })).toHaveLength(9);
    await act(async () => rerender(shell(SCENE.replace('Root', 'Edited'))));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Preview quality options' })).toBeNull();
    expect(button('Preview quality · Performance')).toBeTruthy();
    click('Restore scene defaults');
    expect(quality()).toEqual(DEFAULT_QUALITY);
    expect(view()).toBe(canvas);
  });

  it('remembers Custom across a reload and a comparison with Scene defaults', async () => {
    const first = await mount();
    open();
    toggle('Glow');
    fireEvent.change(screen.getByRole('combobox', { name: 'Render scale' }), { target: { value: '0.5' } });
    const expected = { ...DEFAULT_QUALITY, renderScale: 0.5, glow: false };
    expect(quality()).toEqual(expected);
    expect(button('Custom').getAttribute('aria-pressed')).toBe('true');
    first.unmount();

    const second = await mount();
    expect(quality()).toEqual(expected);
    click('Restore scene defaults');
    second.unmount();

    await mount();
    expect(quality()).toEqual(DEFAULT_QUALITY);
    open();
    click('Custom');
    expect(quality()).toEqual(expected);
  });

  it('keeps old Fog preferences editor-only until an explicit choice and links the Display shortcut', async () => {
    window.localStorage.setItem(SHOW_STORAGE_KEYS.fog, 'false');
    await mount();
    expect(quality().fog).toBe(false);
    click('In-game');
    expect(quality().fog).toBe(true);
    openDisplayMenu();
    toggle('Fog');
    expect(quality().fog).toBe(false);
    openDisplayMenu();
    open();
    toggle('Fog (including volumetric)');
    expect(quality().fog).toBe(true);
    expect(window.localStorage.getItem(SHOW_STORAGE_KEYS.fog)).toBe('true');
    click('Performance');
    expect(quality().fog).toBe(false);
    await act(async () => {
      click('3D');
    });
    expect(quality().fog).toBe(false);
  });

  it('keeps scale and particle preferences in 2D across a reload', async () => {
    const first = await mount(SCENE.replace('Node3D', 'Node'));
    click('2D');
    open();
    click('Performance');
    first.unmount();
    await mount(SCENE.replace('Node3D', 'Node'));
    expect(button('2D').getAttribute('aria-pressed')).toBe('true');
    expect(quality()).toMatchObject({ renderScale: 0.5, particles: false });
  });

  it('applies choices even when storage is unavailable', async () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('Storage unavailable');
    });
    await mount();
    expect(quality()).toEqual(DEFAULT_QUALITY);
    open();
    toggle('Shadows');
    expect(quality().shadows).toBe(false);
  });
});
