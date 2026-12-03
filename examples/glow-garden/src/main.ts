import { mountScene, type Scene } from '@textscene/renderer';
import { Game, type GameState } from './game';
import { listenToKeys } from './keyboard';
import { listenToTouchPad } from './touchPad';
import { findLevel } from './level';
import { openSceneFile } from './project';

const LEVELS = ['res://level_1.tscn', 'res://level_2.tscn'];

declare global {
  interface Window {
    /** What the end-to-end test reads of the running game. */
    glowGarden?: { state(): GameState; scene(): Scene; capture(): Promise<Blob> };
  }
}

const scene = await openSceneFile(LEVELS[0]!);
const view = mountScene(document.getElementById('game')!, scene);
await view.settled;
const game = await Game.start(view, LEVELS, await findLevel(scene));
const keys = listenToKeys(window);
const touch = listenToTouchPad(document.getElementById('pad')!);
const direction = () => {
  const [key, pad] = [keys(), touch()];
  return { x: Math.sign(key.x + pad.x), y: Math.sign(key.y + pad.y) };
};

let last = performance.now();
function frame(now: number) {
  // A hidden tab pauses the frames, so a long gap moves the keeper no further than one frame would.
  const seconds = Math.min((now - last) / 1000, 1 / 20);
  last = now;
  game.tick(seconds, direction());
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.glowGarden = {
  state: () => game.state(),
  scene: () => game.scene,
  capture: async () => {
    await view.settled;
    return view.captureImage();
  },
};
