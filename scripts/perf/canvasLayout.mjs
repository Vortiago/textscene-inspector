export function canvasLayout(THREE, scene, { runs, depth, items }, phases) {
  const stride = 32;
  const groups = Array.from({ length: runs * depth }, (_, i) => {
    const start = stride * Math.floor(i / depth);
    const from = start + (i % depth);
    return { window: { from, own: from, to: start + stride } };
  });
  const frames = Array.from({ length: phases }, (_, phase) => {
    const keys = Array.from({ length: items }, (_, i) => ((i * 83 + phase * 7) % (stride * runs)) + 0.25);
    const boxes = keys.map((_, i) =>
      (i + phase) % 17 === 0
        ? null
        : new THREE.Box3(new THREE.Vector3(i, phase, 0), new THREE.Vector3(i + 1, phase + 1, 0))
    );
    return { keys, boxes };
  });
  const bounds = scene.newGroupBounds?.(groups);
  const drawn = bounds?.drawn ?? new Map();
  const step = bounds
    ? (i) => scene.drawnBoxes(bounds, frames[i % phases])
    : (i) => scene.drawnBoxes(drawn, frames[i % phases], groups);

  // Check every phase against the direct scan, outside the sample. Identity includes the frame.
  for (const [index, { keys, boxes }] of frames.entries()) {
    step(index);
    for (const group of groups) {
      const { from, to, own } = group.window;
      const actual = drawn.get(group);
      let seen = 0;
      for (let j = 0; j < keys.length; j++) {
        const key = keys[j];
        if (!boxes[j] || key < from || key >= to || (key >= own && key < own + 1)) continue;
        if (actual[seen++] !== boxes[j]) throw new Error('Stale canvas group item at phase ' + index);
      }
      if (seen !== actual.length) throw new Error('Extra canvas group item at phase ' + index);
    }
  }

  const packed = new Uint32Array(groups.length + items * depth);
  function snapshot(hash) {
    let count = 0;
    for (const group of groups) {
      const entries = drawn.get(group);
      packed[count++] = entries.length;
      for (const box of entries) packed[count++] = box.min.y * items + box.min.x;
    }
    hash.update(packed.subarray(0, count));
    return count - groups.length;
  }
  return { step, snapshot };
}

/** Walks the visible part of each canvas span, as the render after a clip or a screen read does. */
export function canvasSpans(THREE, scene, windows, { spans, items }, phases) {
  const root = new THREE.Scene();
  const width = items / spans;
  const leaves = [];
  for (let run = 0; run < spans; run++) {
    const branch = new THREE.Group();
    branch.renderOrder = run * width;
    root.add(branch);
    for (let i = 0; i < width; i++) {
      const leaf = new THREE.Group();
      const key = run * width + i;
      leaf.renderOrder = key;
      leaf.visible = key % 17 !== 0;
      if (key % 13 === 0) leaf.layers.set(1);
      branch.add(leaf);
      leaves.push(leaf);
    }
  }
  const keyed = scene.newKeyedScene();
  scene.keyScene(keyed, root, new THREE.OrthographicCamera(), { first: 0, last: items });
  let phase = 0;
  const passes = Array.from({ length: spans }, (_, run) => ({
    from: run * width,
    to: (run + 1) * width,
    admits: (key) => (key + phase) % 11 >= 3,
  }));
  const drawn = new Uint32Array(items);
  let count = 0;
  function visit(leaf) {
    if (leaf.children.length === 0 && leaf.layers.isEnabled(0)) drawn[count++] = leaf.renderOrder;
  }
  const draw = () => root.traverseVisible(visit);
  function step(index) {
    phase = index % phases;
    count = 0;
    for (let run = 0; run < spans; run++) windows.drawKeyedObjects(keyed, passes[run], draw);
  }

  // Compare every draw to the original visibility and layer flags before timing it.
  for (let i = 0; i < phases; i++) {
    step(i);
    let expected = 0;
    for (let key = 0; key < items; key++) {
      const visible = key % 17 !== 0;
      const enabled = key % 13 !== 0;
      if (visible !== leaves[key].visible || enabled !== leaves[key].layers.isEnabled(0))
        throw new Error('Canvas draw changed item ' + key);
      if (visible && enabled && (key + i) % 11 >= 3 && drawn[expected++] !== key)
        throw new Error('Wrong item in canvas span at phase ' + i);
    }
    if (expected !== count) throw new Error('Unexpected canvas draw count at phase ' + i);
  }
  function snapshot(hash) {
    hash.update(drawn.subarray(0, count));
    return count;
  }
  return { step, snapshot };
}
