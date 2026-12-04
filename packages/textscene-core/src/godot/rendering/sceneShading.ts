/** The project settings a renderer builds every scene shader with (`rendering_server.cpp:3736, 3742`). */
export interface SceneShading {
  /** `rendering/shading/overrides/force_vertex_shading`. */
  readonly isVertexShadingForced: boolean;
  /** `rendering/reflections/specular_occlusion/enabled`. */
  readonly hasSpecularOcclusion: boolean;
}

export const GODOT_SCENE_SHADING: SceneShading = { isVertexShadingForced: false, hasSpecularOcclusion: true };
