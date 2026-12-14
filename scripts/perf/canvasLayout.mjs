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
