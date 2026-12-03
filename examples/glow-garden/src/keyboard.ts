/** The direction the arrow keys and WASD hold, each axis -1, 0 or 1. */
export interface Direction {
  readonly x: number;
  readonly y: number;
}

const AXES: Readonly<Record<string, Direction>> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  KeyA: { x: -1, y: 0 },
  KeyD: { x: 1, y: 0 },
  KeyW: { x: 0, y: -1 },
  KeyS: { x: 0, y: 1 },
};

/** Listens on `target` for the keys that move the keeper. */
export function listenToKeys(target: Window): () => Direction {
  const held = new Set<string>();
  target.addEventListener('keydown', (event) => {
    if (!(event.code in AXES)) return;
    held.add(event.code);
    event.preventDefault();
  });
  target.addEventListener('keyup', (event) => held.delete(event.code));
  target.addEventListener('blur', () => held.clear());
  return () => {
    let x = 0;
    let y = 0;
    for (const code of held) {
      x += AXES[code]!.x;
      y += AXES[code]!.y;
    }
    return { x: Math.sign(x), y: Math.sign(y) };
  };
}
