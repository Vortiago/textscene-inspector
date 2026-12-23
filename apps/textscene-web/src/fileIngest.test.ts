import { describe, expect, it, vi } from 'vitest';
import { createFileIngest, type FileIngestDeps } from './fileIngest';

const SCENE = `[gd_scene load_steps=2 format=3]

[ext_resource type="Texture2D" path="res://player.png" id="1"]

[node name="Root" type="Node2D"]
`;
const PROJECT = '[application]\nconfig/project_settings_override="res://game.txt"\n';

const scene = () => new File([SCENE], 'scene.tscn');
const texture = () => new File(['png'], 'player.png');
const readme = () => new File(['text'], 'readme.txt');
const override = () => new File(['[gui]\n'], 'game.txt');

/** A drop target whose project settings load once `answerSettings` runs. */
function dropTarget(missing: readonly string[] = []) {
  const screen = { serial: 0 };
  let answerSettings = () => {};
  const isAnswered = new Promise<void>((resolve) => (answerSettings = resolve));
  const deps = {
    resourceRoot: '',
    missingFiles: () => new Set(missing),
    settingsFiles: {
      tryLoad: async (path: string) => {
        await isAnswered;
        return path === 'res://project.godot' ? PROJECT : null;
      },
    },
    sceneSerial: () => screen.serial,
    confirmDiscardEdits: () => true,
    tearDownIfCrossingCorpus: vi.fn(),
    onTscnUpload: vi.fn(() => void screen.serial++),
    onResourceUpload: vi.fn(),
    reportUploadError: vi.fn(),
    clearUploadError: vi.fn(),
  } satisfies FileIngestDeps;
  return { ...deps, screen, answerSettings: () => answerSettings(), drop: createFileIngest(deps) };
}

describe('createFileIngest', () => {
  it('uploads the files of a scene before the settings answer', async () => {
    const target = dropTarget();
    const image = texture();
    const dropped = target.drop([scene(), image, readme()]);
    await vi.waitFor(() => expect(target.onResourceUpload).toHaveBeenCalledWith('res://player.png', image));

    target.answerSettings();
    await dropped;
    expect(target.onResourceUpload).toHaveBeenCalledTimes(1);
  });

  it('uploads a file that the settings name once they answer', async () => {
    const target = dropTarget();
    const settings = override();
    const dropped = target.drop([settings]);
    target.answerSettings();
    await dropped;
    expect(target.onResourceUpload).toHaveBeenCalledWith('res://game.txt', settings);
    expect(target.reportUploadError).not.toHaveBeenCalled();
  });

  it.each([
    ['beside its scene', [scene(), override()]],
    ['on its own', [override()]],
  ])('uploads no late file %s after another scene replaced the one on screen', async (_where, files) => {
    const target = dropTarget();
    const dropped = target.drop(files);
    await vi.waitFor(() => expect(target.onTscnUpload).toHaveBeenCalledTimes(files.length - 1));
    await new Promise((resolve) => setTimeout(resolve));
    target.screen.serial++;
    target.answerSettings();
    await dropped;
    expect(target.onResourceUpload).not.toHaveBeenCalled();
    expect(target.reportUploadError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('game.txt'));
  });

  it('reports no late file that the settings do not name', async () => {
    const target = dropTarget();
    const dropped = target.drop([readme()]);
    target.screen.serial++;
    target.answerSettings();
    await dropped;
    expect(target.reportUploadError).not.toHaveBeenCalled();
  });

  it('reports a drop that holds no scene and that nothing names', async () => {
    const target = dropTarget();
    target.answerSettings();
    await target.drop([readme()]);
    expect(target.reportUploadError).toHaveBeenCalledTimes(1);
  });

  it('reads no settings where the missing files name each file', async () => {
    const target = dropTarget(['res://player.png']);
    await target.drop([texture()]);
    expect(target.onResourceUpload).toHaveBeenCalledTimes(1);
    expect(target.clearUploadError).toHaveBeenCalledTimes(1);
  });
});
