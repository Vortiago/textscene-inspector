/** The side each flag selects. */
const SIDE_FLAGS = { '--godot': 'godot', '--ours': 'ours' };

/** Throws on an unknown flag or a bare `--only`: either would leave `only` null and render every image. */
export function parseCaptureFlags(argv) {
  const args = { godot: false, ours: false, only: null };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (Object.hasOwn(SIDE_FLAGS, flag)) {
      args[SIDE_FLAGS[flag]] = true;
    } else if (flag === '--only') {
      args.only = argv[++i] ?? null;
      if (!args.only) throw new Error('--only needs a name fragment');
    } else {
      throw new Error(`Unknown flag ${flag}`);
    }
  }
  if (!args.godot && !args.ours) {
    args.godot = true;
    args.ours = true;
  }
  return args;
}
