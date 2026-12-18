export interface SurfaceGlb {
  readonly positions: number[];
  readonly normals?: number[];
  readonly uvs?: number[];
  readonly tangents?: number[];
  /** `rgba` per vertex, as `COLOR_0`. */
  readonly colors?: number[];
  readonly indices?: number[];
  readonly targets?: { POSITION?: number[]; NORMAL?: number[]; TANGENT?: number[] }[];
  readonly skin?: SurfaceSkin;
}

/** A skin whose joints are glTF nodes after the surface's own node, the first a scene root. */
export interface SurfaceSkin {
  /** Four joint indices per vertex. */
  readonly joints: number[];
  /** Four weights per vertex. */
  readonly weights: number[];
  readonly nodes: { name: string; translation?: number[]; rotation?: number[]; children?: number[] }[];
  /** Each joint's index in `nodes`. */
  readonly jointNodes: number[];
  /** Column-major, sixteen per joint. */
  readonly inverseBindMatrices: number[];
}

export function surfaceGlb(surface: SurfaceGlb): ArrayBuffer;
