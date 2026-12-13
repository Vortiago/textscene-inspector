export class LightBounds {
  readonly min: [number, number, number] = [0, 0, 0];
  readonly max: [number, number, number] = [0, 0, 0];

  /** @perFrame */
  set(x: number, y: number, minZ: number, maxZ: number): this {
    this.min[0] = -x;
    this.min[1] = -y;
    this.min[2] = minZ;
    this.max[0] = x;
    this.max[1] = y;
    this.max[2] = maxZ;
    return this;
  }
}
