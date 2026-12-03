import type { Direction } from './keyboard';

/** Listens on the buttons under `pad` whose `data-x` and `data-y` give the direction each holds. */
export function listenToTouchPad(pad: HTMLElement): () => Direction {
  const held = new Map<number, Direction>();
  pad.addEventListener('pointerdown', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-x]');
    if (!button) return;
    held.set(event.pointerId, { x: Number(button.dataset.x), y: Number(button.dataset.y) });
    button.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  for (const type of ['pointerup', 'pointercancel'] as const)
    pad.addEventListener(type, (event) => held.delete(event.pointerId));
  return () => {
    let x = 0;
    let y = 0;
    for (const direction of held.values()) {
      x += direction.x;
      y += direction.y;
    }
    return { x: Math.sign(x), y: Math.sign(y) };
  };
}
