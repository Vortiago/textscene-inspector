import * as THREE from 'three';
import {
  abs,
  clamp,
  cubeTexture,
  dot,
  float,
  floor,
  If,
  max,
  mix,
  normalize,
  positionGeometry,
  sign,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
  Fn,
} from 'three/tsl';
import { NodeMaterial, type CubeTextureNode, type Node, type UniformNode } from 'three/webgpu';
import { perObject } from '@textscene/utils/perObject';
import type { PositionalShadowSlot } from '../../../godot/rendering/lights/positionalShadowAtlas.js';
import { drawOffscreen } from '../../pipeline/drawOffscreen.js';
import { hasNodesHandler } from '../../pipeline/nodeObject.js';
import { atlasColourOf } from '../../spatial/shadowAtlasDepth.js';
import type { Float, Vec2, Vec3 } from '../../tslTypes.js';
import { lightPoseMatrix } from './lightPose.js';
import { positionalShadowAtlas } from './shadowAtlasTarget.js';
import { OMNI_SHADOW_PARABOLOID_SIGNS } from '../../../godot/rendering/lights/positionalShadow.js';

/** The uniforms of one copy, which `OmniShadowCopy.copy` writes before each draw. */
interface CopyUniforms {
  readonly cube: CubeTextureNode;
  readonly faceSize: UniformNode<'float', number>;
  readonly zNear: UniformNode<'float', number>;
  readonly zFar: UniformNode<'float', number>;
  readonly texelSize: UniformNode<'float', number>;
  readonly paraboloidSign: UniformNode<'float', number>;
  readonly lightToWorld: UniformNode<'mat3', THREE.Matrix3>;
}

const asFloat = (node: unknown) => node as Float;
const asVec2 = (node: unknown) => node as Vec2;
const asVec3 = (node: unknown) => node as Vec3;

/** The texel `texel` of the face `major` selects, read unfiltered. */
function cubeTexel(u: CopyUniforms, major: Vec3, sAxis: Vec3, tAxis: Vec3, texel: Vec2): Float {
  const face = texel.add(0.5).div(asFloat(u.faceSize)).mul(2).sub(1);
  const direction = major.add(sAxis.mul(face.x)).add(tAxis.mul(face.y));
  return asFloat(u.cube.sample(direction).level(asFloat(float(0))).r);
}

/** Filters four texels by hand: a depth texture reads unfiltered (OpenGL ES 3.0 §3.8.13, Table 3.21). */
function cubeDepth(u: CopyUniforms, dir: Vec3): Float {
  const a = abs(dir);
  const ma = float(0).toVar();
  const major = vec3(0).toVar();
  const sAxis = vec3(0).toVar();
  const tAxis = vec3(0).toVar();
  If(a.x.greaterThanEqual(a.y).and(a.x.greaterThanEqual(a.z)), () => {
    ma.assign(a.x);
    major.assign(vec3(sign(dir.x), 0, 0));
    sAxis.assign(vec3(0, 0, sign(dir.x).negate()));
    tAxis.assign(vec3(0, -1, 0));
  })
    .ElseIf(a.y.greaterThanEqual(a.z), () => {
      ma.assign(a.y);
      major.assign(vec3(0, sign(dir.y), 0));
      sAxis.assign(vec3(1, 0, 0));
      tAxis.assign(vec3(0, 0, sign(dir.y)));
    })
    .Else(() => {
      ma.assign(a.z);
      major.assign(vec3(0, 0, sign(dir.z)));
      sAxis.assign(vec3(sign(dir.z), 0, 0));
      tAxis.assign(vec3(0, -1, 0));
    });
  const [mj, sx, tx] = [asVec3(major), asVec3(sAxis), asVec3(tAxis)];
  const face = vec2(dot(dir, sx), dot(dir, tx)).div(asFloat(ma));
  const texel = face.mul(0.5).add(0.5).mul(asFloat(u.faceSize)).sub(0.5);
  const base = floor(texel);
  const f = texel.sub(base);
  const read = (x: number, y: number) => cubeTexel(u, mj, sx, tx, asVec2(base.add(vec2(x, y))));
  const bottom = mix(read(0, 0), read(1, 0), f.x);
  const top = mix(read(0, 1), read(1, 1), f.x);
  return asFloat(mix(bottom, top, f.y));
}

/** `cube_to_dp.glsl` fragment depth, read through Godot's linear sampler (`copy_effects.cpp:1104`). */
function copyDepth(u: CopyUniforms, vUv: Vec2): Float {
  const texelSize = asFloat(u.texelSize);
  const uv = clamp(vUv.mul(texelSize.mul(2).add(1)).sub(texelSize), vec2(0), vec2(1));
  const flat = asVec2(uv.mul(2).sub(1));
  const bent = normalize(vec3(flat, float(0.5).mul(float(1).sub(dot(flat, flat)))));
  const normal = vec3(bent.xy, bent.z.mul(asFloat(u.paraboloidSign)));
  const dir = asVec3(u.lightToWorld.mul(normal));
  const a = abs(dir);
  const axisCos = max(max(a.x, a.y), a.z);
  const ndcDepth = cubeDepth(u, dir).mul(2).sub(1);
  const [zNear, zFar] = [asFloat(u.zNear), asFloat(u.zFar)];
  const viewDepth = zNear
    .mul(zFar)
    .mul(2)
    .div(zFar.add(zNear).sub(ndcDepth.mul(zFar.sub(zNear))));
  return asFloat(viewDepth.div(axisCos).div(zFar));
}

/** The depth always passes (`cube_to_dp.glsl`), and the colour holds it too, for the blocker search. */
function copyPass(): { material: NodeMaterial; uniforms: CopyUniforms } {
  const uniforms: CopyUniforms = {
    // A depth placeholder: TSL turns x over for a cube that is neither a depth nor a target texture.
    cube: cubeTexture(
      new THREE.CubeDepthTexture(1) as unknown as THREE.CubeTexture
    ) as unknown as CubeTextureNode,
    faceSize: uniform(1),
    zNear: uniform(0),
    zFar: uniform(1),
    texelSize: uniform(0),
    paraboloidSign: uniform(-1),
    lightToWorld: uniform(new THREE.Matrix3()),
  };
  const vUv = varying(positionGeometry.xy.add(0.5)) as unknown as Vec2;
  const material = new NodeMaterial();
  material.name = 'OmniShadowCopy';
  material.vertexNode = vec4(positionGeometry.xy.mul(2), 0, 1) as unknown as Node;
  const depth = Fn(() => copyDepth(uniforms, vUv))() as unknown as Float;
  material.depthNode = depth as unknown as Node;
  material.fragmentNode = atlasColourOf('bytes', float(1).sub(depth) as unknown as Node);
  Object.assign(material, {
    depthTest: true,
    depthFunc: THREE.AlwaysDepth,
    depthWrite: true,
    blending: THREE.NoBlending,
    toneMapped: false,
  });
  return { material, uniforms };
}

/** The camera the copy's quad renders through, which ignores every matrix. */
const quadCamera = new THREE.Camera();

/** One quad per renderer: three's dispose listener on a drawn geometry would keep every renderer alive. */
const quadFor = perObject<THREE.WebGLRenderer, THREE.Mesh>(() => {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1));
  quad.frustumCulled = false;
  return quad;
});

/** Written only by `OmniShadowCopy.copy`, and valid only inside that call. */
const scratchLightPose = new THREE.Matrix4();

export class OmniShadowCopy {
  /** The material each slot's quad wears, and the uniforms `copy` writes before its draws. */
  readonly pass = copyPass();
  /** The pass `drawParaboloids` draws. Written only by `copy`, and read inside that call. */
  private copyRenderer!: THREE.WebGLRenderer;
  private copySlot!: PositionalShadowSlot;

  /**
   * The far plane is the range (`render_forward_clustered.cpp:2732-2734`, r187 `WebGLShadowMap.js:304-311`).
   * @perFrame
   */
  copy(renderer: THREE.WebGLRenderer, light: THREE.PointLight, slot: PositionalShadowSlot): void {
    const cube = light.shadow.map;
    if (!slot.paraboloidStep || !(cube instanceof THREE.WebGLCubeRenderTarget)) return;
    // The previewer loads the handler after its first paint, to keep TSL off that paint.
    if (!hasNodesHandler(renderer)) return;
    const { uniforms } = this.pass;
    uniforms.cube.value = cube.depthTexture as unknown as THREE.CubeTexture;
    uniforms.faceSize.value = cube.width;
    uniforms.zNear.value = light.shadow.camera.near;
    uniforms.zFar.value = light.shadow.camera.far;
    uniforms.texelSize.value = 1 / slot.size;
    // `setFromMatrix4` keeps the pose's rotation and drops its translation.
    uniforms.lightToWorld.value.setFromMatrix4(lightPoseMatrix(light, scratchLightPose));
    this.copyRenderer = renderer;
    this.copySlot = slot;
    drawOffscreen(renderer, this.drawParaboloids);
  }

  /** @perFrame */
  private readonly drawParaboloids = (): void => {
    const { uniforms } = this.pass;
    for (let paraboloid = 0; paraboloid < OMNI_SHADOW_PARABOLOID_SIGNS.length; paraboloid++) {
      uniforms.paraboloidSign.value = OMNI_SHADOW_PARABOLOID_SIGNS[paraboloid]!;
      this.drawInto(this.copyRenderer, this.copySlot, paraboloid);
    }
  };

  dispose(): void {
    this.pass.material.dispose();
  }

  /** No count in the frame's render info, which three would reset (r187 `WebGLRenderer.js:1744`). */
  private drawInto(renderer: THREE.WebGLRenderer, slot: PositionalShadowSlot, paraboloid: number): void {
    const atlas = positionalShadowAtlas();
    const [stepX, stepY] = slot.paraboloidStep!;
    const x = slot.x + paraboloid * stepX * slot.size;
    const y = slot.y + paraboloid * stepY * slot.size;
    atlas.viewport.set(x, y, slot.size, slot.size);
    atlas.scissor.set(x, y, slot.size, slot.size);
    atlas.scissorTest = true;
    const { autoReset } = renderer.info;
    renderer.info.autoReset = false;
    try {
      const quad = quadFor(renderer);
      quad.material = this.pass.material;
      renderer.setRenderTarget(atlas);
      renderer.render(quad, quadCamera);
    } finally {
      renderer.info.autoReset = autoReset;
    }
  }
}
