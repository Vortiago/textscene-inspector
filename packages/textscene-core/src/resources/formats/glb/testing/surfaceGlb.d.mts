export interface SurfaceGlb {
  readonly positions: number[];
  readonly normals: number[];
  readonly uvs?: number[];
  readonly tangents?: number[];
  readonly indices?: number[];
  readonly targets?: { POSITION?: number[]; NORMAL?: number[]; TANGENT?: number[] }[];
}

export function surfaceGlb(surface: SurfaceGlb): ArrayBuffer;
