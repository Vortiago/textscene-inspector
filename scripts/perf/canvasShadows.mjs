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

/** Record the ordered submissions at the WebGL boundary. The renderer computes visibility and placement. */
export function canvasShadows(THREE, TemplateShadows, { lights, casters, updates, edits }) {
  const view = {
    camera: new THREE.OrthographicCamera(-320, 320, 180, -180),
    size: { width: 640, height: 360 },
  };
  const gl = { extensions: { has: () => true } };
  const pass = new TemplateShadows();
  const sources = new Map(Array.from({ length: lights }, (_, i) => [i, lamp(i)]));
  const objects = Array.from({ length: casters }, (_, i) => caster(THREE, i));
  const words = new Uint32Array(2 * lights * (edits ? updates : 1));
  const placements = new Float64Array(edits ? updates : 1);
  let moved = 0;
  let redraws = 0;
  const atlas = {
    size: 1024,
    texture: new THREE.Texture(),
    drawing(_gl, work) {
      redraws++;
      work();
    },
    setOccluders(occluders) {
      placements[redraws - 1] = occluders[moved].onScreen.tx;
    },
    drawPositional(_gl, index, light, _occluders, selected) {
      let digest = 0;
      for (const at of selected) digest = (Math.imul(digest, 31) + at + 1) >>> 0;
      const offset = 2 * ((redraws - 1) * lights + index);
      words[offset] = selected.length;
      words[offset + 1] = digest;
      return { matrix: light.onScreen, yOffset: index, zFar: light.radius };
    },
    dispose() {
      this.texture.dispose();
    },
  };
  pass.addLitDraw({}, { createAtlas: () => atlas, occluderGeometry: () => new THREE.BufferGeometry() });
  const draw = () => pass.draw(gl, view, sources, objects, atlas.size);
  draw();
  function step(phase) {
    redraws = 0;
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
    hash.update(words);
    hash.update(placements);
    return count;
  }
  return { step, snapshot, dispose: () => pass.dispose() };
}
