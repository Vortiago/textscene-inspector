/** Each camera's opening for one scene: under way, or landed so the pose a camera shows is the scene's. */
export interface Openings {
  scene: string;
  cameras: Map<string, 'opening' | 'landed'>;
}

export function hasLanded(openings: Openings, scene: string, type: string): boolean {
  return openings.scene === scene && openings.cameras.get(type) === 'landed';
}
