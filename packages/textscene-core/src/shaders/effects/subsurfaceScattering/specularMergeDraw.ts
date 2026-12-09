/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import { int, varyingProperty, vertexIndex } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { NodeMaterial } from 'three/webgpu';
import { readAsStored, readRowsReversed } from '../../language/readAsStored.js';
import { emitTemplateStage, programResources } from '../../template/emitTemplate.js';
import { ownTemplateStage } from '../../template/link.js';
import type { StageName } from '../../template/stages.js';
import type { TemplatePass } from '../../template/compute/drawCompute.js';

const TEMPLATE = 'effects/specular_merge.glsl';

/** `SPECULAR_MERGE_ADD`, which adds the specular light to the diffuse (`copy_effects.cpp:1460-1462`). */
const MERGE_DEFINES = '\n#define MODE_MERGE\n';

/** It writes WebGL's rows, and the diffuse buffer holds Godot's, so that one reads reversed. */
export function specularMergeDraw(): TemplatePass {
  const stage = (name: StageName) => ownTemplateStage(TEMPLATE, name, MERGE_DEFINES);
  const resources = programResources({});
  const uvInterp = varyingProperty('vec2', 'uv_interp') as unknown as Node;
  const vertex = emitTemplateStage(
    stage('vertex'),
    new Map([
      ['gl_VertexIndex', int(vertexIndex) as unknown as Node],
      ['uv_interp', uvInterp],
    ]),
    { name: 'gl_Position', type: 'vec4' },
    resources
  );
  const fragment = emitTemplateStage(
    stage('fragment'),
    new Map([['uv_interp', uvInterp]]),
    { name: 'frag_color', type: 'vec4' },
    resources
  );
  for (const texture of resources.textures.values()) readAsStored(texture);
  readRowsReversed(resources.textures.get('diffuse')!);
  const material = new NodeMaterial();
  material.vertexNode = vertex.result;
  material.fragmentNode = fragment.result;
  Object.assign(material, {
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    toneMapped: false,
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.name = TEMPLATE;
  return { mesh, uniforms: resources.uniforms.byName, textures: resources.textures };
}
