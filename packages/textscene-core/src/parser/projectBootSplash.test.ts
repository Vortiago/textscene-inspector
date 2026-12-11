import { describe, expect, it } from 'vitest';
import { projectBootSplash } from './projectBootSplash';

describe('projectBootSplash', () => {
  it("gives Godot's defaults with no project", () => {
    expect(projectBootSplash(null)).toEqual({
      color: { r: 0.14, g: 0.14, b: 0.14, a: 1 },
      image: null,
      stretchMode: 'KEEP',
      usesFilter: true,
    });
  });

  it('reads the colour, image, stretch mode and filter a project sets', () => {
    const settings = {
      'application/boot_splash/bg_color': 'Color(0, 0, 0, 0)',
      'application/boot_splash/image': 'res://splash.png',
      'application/boot_splash/stretch_mode': '4',
      'application/boot_splash/use_filter': 'false',
    };

    expect(projectBootSplash(settings)).toEqual({
      color: { r: 0, g: 0, b: 0, a: 0 },
      image: 'res://splash.png',
      stretchMode: 'COVER',
      usesFilter: false,
    });
  });

  it('shows no image when show_image is off', () => {
    const settings = {
      'application/boot_splash/image': 'res://splash.png',
      'application/boot_splash/show_image': 'false',
    };

    expect(projectBootSplash(settings).image).toBeNull();
  });

  it('maps the old fullsize setting to a stretch mode, as Godot does when it loads the project', () => {
    expect(projectBootSplash({ 'application/boot_splash/fullsize': 'false' }).stretchMode).toBe('DISABLED');
  });

  it('keeps the default stretch mode for one the enum lacks (edge case)', () => {
    expect(projectBootSplash({ 'application/boot_splash/stretch_mode': '9' }).stretchMode).toBe('KEEP');
  });
});
