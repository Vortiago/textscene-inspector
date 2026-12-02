import type { NodeHandle, Scene } from '@textscene/renderer';
import { parseVector2, type Vector2 } from './vector2';

export interface Firefly {
  readonly node: NodeHandle;
  readonly player: NodeHandle;
  readonly at: Vector2;
  isCollected: boolean;
  isHidden: boolean;
}

/** The nodes of one level the game moves and reads, found once its sub-scenes have loaded. */
export interface Level {
  readonly scene: Scene;
  readonly name: string;
  readonly keeper: NodeHandle;
  readonly sprite: NodeHandle;
  readonly gate: Vector2;
  readonly gateAnimation: NodeHandle;
  readonly count: NodeHandle;
  readonly fireflies: readonly Firefly[];
}

export async function findLevel(scene: Scene): Promise<Level> {
  const fireflies = await Promise.all(
    scene
      .getNode('Fireflies')
      .getChildren()
      .map(async (node) => ({
        node,
        player: node.getNode('AnimationPlayer'),
        at: parseVector2(await node.get('position')),
        isCollected: false,
        isHidden: false,
      }))
  );
  const root = scene.getNode('.');
  return {
    scene,
    name: root.name,
    keeper: scene.getNode('Keeper'),
    sprite: scene.getNode('Keeper/Sprite'),
    gate: parseVector2(await scene.getNode('Gate').get('position')),
    gateAnimation: scene.getNode('GateAnimation'),
    count: scene.getNode('HUD/Count'),
    fireflies,
  };
}
