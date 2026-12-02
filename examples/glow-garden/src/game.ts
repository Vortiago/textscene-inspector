import type { Scene, View } from '@textscene/renderer';
import type { Direction } from './keyboard';
import { findLevel, type Level } from './level';
import { openSceneFile } from './project';
import { distance, parseVector2, vector2, type Vector2 } from './vector2';

/** The window of `project.godot`, which the keeper stays inside. */
const WINDOW = { width: 320, height: 180 };
const KEEPER_SPEED = 80;
/** The keeper's sprite is 16 px wide, so a firefly this close touches it. */
const REACH = 12;

/** What the page and its test read of the game. */
export interface GameState {
  readonly level: string;
  readonly keeper: Vector2;
  readonly collected: number;
  readonly total: number;
  readonly isWalking: boolean;
  readonly isGateOpen: boolean;
  readonly isWon: boolean;
}

export class Game {
  private keeperAt: Vector2 = { x: 0, y: 0 };
  private isWalking = false;
  private isGateOpen = false;
  private isWon = false;
  /** Written only by `nextLevel`: true while the view changes scene, when no input moves the keeper. */
  private isSwitching = false;

  private constructor(
    private readonly view: View,
    private readonly levelPaths: readonly string[],
    private levelIndex: number,
    private level: Level
  ) {}

  /** Starts the first level, which `view` already shows. */
  static async start(view: View, levelPaths: readonly string[], level: Level): Promise<Game> {
    const game = new Game(view, levelPaths, 0, level);
    await game.enterLevel(level);
    return game;
  }

  /** The scene of the level the view shows. */
  get scene(): Scene {
    return this.level.scene;
  }

  state(): GameState {
    return {
      level: this.level.name,
      keeper: this.keeperAt,
      collected: this.collectedCount(),
      total: this.level.fireflies.length,
      isWalking: this.isWalking,
      isGateOpen: this.isGateOpen,
      isWon: this.isWon,
    };
  }

  tick(seconds: number, direction: Direction): void {
    if (this.isSwitching || this.isWon) return;
    void this.walk(seconds, direction);
    this.collectTouched();
    void this.hideCollected();
    if (this.isGateOpen && distance(this.keeperAt, this.level.gate) < REACH * 2) void this.nextLevel();
  }

  private async enterLevel(level: Level): Promise<void> {
    await Promise.all(level.fireflies.map(({ player }) => player.call('play', 'pulse')));
    this.keeperAt = parseVector2(await level.keeper.get('position'));
    this.isWalking = false;
    this.isGateOpen = false;
    this.level = level;
    await this.showCount();
  }

  private async walk(seconds: number, { x, y }: Direction): Promise<void> {
    const isMoving = x !== 0 || y !== 0;
    if (isMoving) {
      const step = (KEEPER_SPEED * seconds) / Math.hypot(x, y);
      this.keeperAt = {
        x: clamp(this.keeperAt.x + x * step, 8, WINDOW.width - 8),
        y: clamp(this.keeperAt.y + y * step, 8, WINDOW.height - 8),
      };
      void this.level.keeper.set('position', vector2(this.keeperAt));
      if (x !== 0) void this.level.sprite.set('flip_h', x < 0);
    }
    if (isMoving === this.isWalking) return;
    this.isWalking = isMoving;
    await this.level.sprite.call(isMoving ? 'play' : 'stop', ...(isMoving ? ['walk'] : []));
  }

  private collectTouched(): void {
    for (const firefly of this.level.fireflies) {
      if (firefly.isCollected || distance(firefly.at, this.keeperAt) > REACH) continue;
      firefly.isCollected = true;
      void firefly.player.call('play', 'collect');
      void this.showCount();
      if (this.collectedCount() === this.level.fireflies.length) void this.openGate();
    }
  }

  /** A collected firefly leaves once its `collect` animation has run to its end. */
  private async hideCollected(): Promise<void> {
    for (const firefly of this.level.fireflies) {
      if (!firefly.isCollected || firefly.isHidden) continue;
      if (await firefly.player.call('is_playing')) continue;
      firefly.isHidden = true;
      await firefly.node.set('visible', false);
    }
  }

  private async openGate(): Promise<void> {
    await this.level.gateAnimation.call('play', 'open');
    this.isGateOpen = true;
  }

  private async nextLevel(): Promise<void> {
    if (this.levelIndex === this.levelPaths.length - 1) {
      this.isWon = true;
      await this.level.count.set('text', 'Every firefly is home!');
      return;
    }
    this.isSwitching = true;
    const left = this.level.scene;
    this.levelIndex++;
    const scene = await openSceneFile(this.levelPaths[this.levelIndex]!);
    this.view.update({ scene });
    left.dispose();
    await this.view.settled;
    await this.enterLevel(await findLevel(scene));
    this.isSwitching = false;
  }

  private async showCount(): Promise<void> {
    await this.level.count.set(
      'text',
      `${this.level.name}: ${this.collectedCount()} / ${this.level.fireflies.length}`
    );
  }

  private collectedCount(): number {
    return this.level.fireflies.filter((firefly) => firefly.isCollected).length;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
