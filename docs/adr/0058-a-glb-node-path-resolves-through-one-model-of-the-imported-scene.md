# A GLB node path resolves through one model of the imported scene

- Status: Accepted
- Related: ADR-0014 (the GLB animation driver), ADR-0008 (typed nodes inside a GLB).

## Context

A scene names a node inside an instanced `.glb` by the path Godot's glTF importer gives it. The
importer builds nodes that three's graph does not hold (a `Skeleton3D`, a `BoneAttachment3D` for
each bone with a child, and a skinned mesh moved under its `Skeleton3D`), and it names every node
by a rule that depends on `gltf/naming_version` and `nodes/import_as_skeleton_bones`. Overrides,
typed nodes, sidecar layers and animation tracks each matched a path to three's graph in their own
way, and the matchers guessed: an ordered subsequence of the names, or the nearest ancestor. A
guess binds the wrong node when two nodes share a name, and it hides a path that is wrong.

## Decision

One function, `gltfImportScene` in `godot/import/`, gives each glTF node its full Godot path from
the importer's source (`gltf_document.cpp`). A loaded GLB carries those paths on its objects, and
every consumer finds an object by the whole path. A path that names no node logs one warning and
binds nothing.

- `gltfImportScene.godot.json` records the path, class, stored values and bone list of each node,
  and whether the root is visible, from headless Godot imports. A test compares the model with those records for every file, naming version
  and bone mode. A file with content the importer cannot build has a record for naming version 2 alone,
  since Godot crashes on it under 0 and 1.
  `measure.mjs` regenerates the records.
- A Skeleton3D and a BoneAttachment3D are frame groups (`frameGroups.ts`), so a write to either node
  has an object to land on. Lookups see through the groups, so a relative path does not change.
- A skinned mesh sits in skeleton space as in Godot (`skinnedMeshSpace.ts`). Ask `godotMatrixWorld`
  for the matrix of its node, never `matrixWorld`.
- The live tree holds the imported nodes themselves (`importedNodes.ts`), each with the class and
  the light or camera values the importer gives it, and each Node3D with its transform. A pass and the scene API read them
  as they read a node of a scene file. No second tree holds the import poses.
- An override heading writes over the import values in heading order. A pass writes over both.
- A **GLB part** is no node. The scene tree panel lists it below its node through `getGlbParts`.
- `writeGlbTransforms` writes the local transform of each imported node except a BoneAttachment3D: from
  its relay, else its last heading, else its import pose. When a relay or a heading goes away, the node
  takes the next of these. `useCarriedGlbNodes` moves a node on each frame of a clip that moves the
  bone its relay rides. `applyGlbSkeletonOverrides` seats each BoneAttachment3D.
- A `top_level` imported node stands in a `SpaceAnchoredObject`, as a `top_level` Node3D of a scene
  file does.
- An imported Skeleton3D uses the importer's bone order. The previewer applies the same setters
  as for a Skeleton3D in the scene. Each GLB instance gets its own local bone poses.
- The attachment pass reads the imported frames at their Godot paths. It applies the same setters
  to an imported BoneAttachment3D as to a scene attachment, starting at its imported bone pose.
- The previewer warns once per skeleton for an ignored `motion_scale`.
- Rejected: a fuzzy match that falls back when the exact path fails. It gives the wrong answer
  silently, and it needs a second model to explain a miss.

## Consequences

A glTF node can become a Godot bone and still have a mesh, camera or light.
The previewer gives the bone and its content separate objects. A glTF transform track moves the bone.
A scene transform track or override on the content sets its own transform.
Editing a bone pose keeps both animation targets.
