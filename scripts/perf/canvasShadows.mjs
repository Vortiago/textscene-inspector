function lamp(index) {
  const x = 100 + (index % 4) * 145;
  const y = index < 4 ? 100 : 245;
  const light = {
    kind: 'point',
    term: { shadow: { color: { r: 0, g: 0, b: 0, a: 1 }, itemCullMask: 1 << (index % 2), filterSmooth: 0 } },
    onScreen: { a: 1, b: 0, c: 0, d: 1, tx: x, ty: y },
    radius: Math.hypot(240, 180),
    rect: [
      { x: x - 120, y: y - 90 },
      { x: x + 120, y: y - 90 },
      { x: x + 120, y: y + 90 },
      { x: x - 120, y: y + 90 },
    ],
  };
  return { rowSource: { shadowedLight: () => light } };
}

function caster(THREE, index) {
  const object = new THREE.Object3D();
  object.position.set((index % 32) * 20 - 310, 170 - Math.floor(index / 32) * 22, 0);
  object.rotation.z = index * 0.15;
  const edges = new Float32Array([-6, -4, 6, -4, 6, -4, 6, 4, 6, 4, -6, 4, -6, 4, -6, -4]);
  return { object, edges, cullMode: index % 3, occluderLightMask: 1 + (index % 3), sdf: null };
}

/** Run the live renderer and shader packing. Count submissions where the driver would draw the quads. */
export function canvasShadows(
  THREE,
  TemplateShadows,
  CanvasShadowAtlas,
  { lights, casters, updates, edits }
) {
  const view = {
    camera: new THREE.OrthographicCamera(-320, 320, 180, -180),
    size: { width: 640, height: 360 },
  };
  let submissions = 0;
  const context = { COLOR: 0, DEPTH: 1, clearBufferfv() {} };
  const gl = {
    extensions: { has: () => true },
    getRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setRenderTarget() {},
    getContext: () => context,
    state: { buffers: { color: { setMask() {} }, depth: { setMask() {} } } },
    render() {
      submissions++;
    },
  };
  const pass = new TemplateShadows();
  const sources = new Map(Array.from({ length: lights }, (_, i) => [i, lamp(i)]));
  const objects = Array.from({ length: casters }, (_, i) => caster(THREE, i));
  const words = new Uint32Array(2 * lights * (edits ? updates : 1));
  const placements = new Float64Array(edits ? updates : 1);
  let moved = 0;
  let redraws = 0;
  class MeasuredAtlas extends CanvasShadowAtlas {
    drawing(renderer, work) {
      redraws++;
      super.drawing(renderer, work);
    }
    setOccluders(occluders) {
      placements[redraws - 1] = occluders[moved].onScreen.tx;
      super.setOccluders(occluders);
    }
    drawPositional(renderer, index, light, occluders, selected) {
      let digest = 0;
      for (let i = 0; i < selected.length; i++) digest = (Math.imul(digest, 31) + selected[i] + 1) >>> 0;
      const offset = 2 * ((redraws - 1) * lights + index);
      words[offset] = selected.length;
      words[offset + 1] = digest;
      return super.drawPositional(renderer, index, light, occluders, selected);
    }
  }
  const atlas = new MeasuredAtlas(1024);
  pass.addLitDraw({}, { createAtlas: () => atlas, occluderGeometry: () => new THREE.BufferGeometry() });
  const draw = () => pass.draw(gl, view, sources, objects, atlas.size);
  draw();
  function step(phase) {
    redraws = 0;
    submissions = 0;
    for (let i = 0; i < updates; i++) {
      if (edits) {
        // Step across rows and columns, visiting all 512 casters before the sequence repeats.
        moved = ((phase * updates + i) * 37) % objects.length;
        const object = objects[moved].object;
        object.position.x = -object.position.x;
      }
      draw();
    }
  }
  function snapshot(hash) {
    if (redraws !== (edits ? updates : 0))
      throw new Error('Unexpected canvas shadow atlas redraw count: ' + redraws);
    let count = 0;
    for (let i = 0; i < words.length; i += 2) {
      if (!pass.rowOf((i / 2) % lights) || !words[i] || words[i] >= casters)
        throw new Error('Expected a partially shadowed light');
      count += words[i];
    }
    if (submissions !== (edits ? count * 4 : 0))
      throw new Error('Expected each quadrant to draw every selected caster');
    hash.update(words);
    hash.update(placements);
    return count;
  }
  return { step, snapshot, dispose: () => pass.dispose() };
}
