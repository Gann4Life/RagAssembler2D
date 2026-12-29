# 2. Object model

Every ragdoll is a tree of world objects whose parent is the **root**.

```
root (the ragdoll)        world object: locked transform + global animation channels
├── body                  rigid body, made of one or more shapes
│   └── shape (fixture)   circle | box | polygon, optionally with a sprite
├── joint                 revolute (hinge) joint between two bodies
├── clip                  animation: tracks + events
└── sprite asset          image referenced by shapes and sprite tracks
```

## 2.1 Root (the ragdoll itself)
The root is a **parent object in the world**, not a physics body.

- It has its own transform (`position`, `angle`), **locked** in the editor: nothing in the editor changes it (no transform gizmo, no drag or rotation, read-only in the inspector). New documents have `position` (0, 0) and `angle` 0, so the root frame is the world frame. A loaded file keeps its stored values, and the editor draws its children through them; Save writes them back unchanged ([§6.2](06-file-format.md#62-field-reference)). It is drawn in the viewport as a pivot gizmo and can be selected ([§5.5](05-5-tools.md#55-tools)).
- Body positions, body angles and joint anchors are stored **local to the root**.
- It has its own inspector and is always the first node in the Hierarchy.
- Its `name` (default `root`) is the ragdoll's name: the user renames it in the Hierarchy or the inspector ([§5.6](05-6-hierarchy-assets-problems.md#56-hierarchy-assets-and-problems-panels), [§5.7](05-7-inspector.md#57-inspector--properties-panel)), and Save writes it as `meta.name` and suggests `<name>.rag.json` ([§5.3](05-3-header.md#53-header)).
- It owns the **global animation channels** `strength`, `balance`, `gain` and `damping` ([§4.2](04-animation-model.md#42-channels)). They are **multipliers in 0–1, default 1**, and they never replace joint values. This is how a whole ragdoll can go limp from a single track, without keying every joint; `balance` releases the balance controller on its own ([§3.2](03-physics-drive-model.md#32-balance-controller-rootbody-orientation)).
- At runtime, the spawn transform (`x`, `y`, `angle`, `flipX`) is applied to the root. After spawning, `rag.position` / `rag.angle` follow `rootBody`.

`rootBody` is the body from which the joint tree is built (any body of the creature). It is used for the Hierarchy tree, forward-kinematics preview, the balance controller ([§3.2](03-physics-drive-model.md#32-balance-controller-rootbody-orientation)) and the runtime position. A heavy, central body (torso, pelvis) works best: the balance controller tracks its orientation. While it is `null` (a new ragdoll), the first body created becomes `rootBody`. Deleting the `rootBody` body sets it to the first remaining body in `bodies` order, or `null` when none is left.

**Set as root body** ([§5.6](05-6-hierarchy-assets-problems.md#56-hierarchy-assets-and-problems-panels)) makes another body `rootBody` so that every clip keeps its look:
- **Joints are not changed.** No `bodyA`/`bodyB` swap, so `anchor`, limits, motor, `aimAxis` and every joint `angle` key keep their meaning (bodyB relative to bodyA, [§2.4](#24-joints)); the joints whose `bodyA` is now the child are **reversed joints**. The tree, the Hierarchy and FK follow the new `rootBody` at once.
- **Root `bodyAngle` keys are converted** in every clip, because they now orient another body. Let `P` be the path of tree joints from the old `rootBody` to the new one in the old spanning tree, and `s_j` = +1 when the path crosses joint `j` from its bodyA to its bodyB, −1 otherwise. The new track is
  `newBodyAngle(t) = oldBodyAngle(t) + Σ_{j∈P} s_j · angle_j(t)`,
  each term evaluated from that clip alone (a missing or empty track counts as its default 0, [§4.2](04-animation-model.md#42-channels)). The same formula holds for override and additive clips, since both resolve linearly.
  - Keys: one per time in the union of the key times of the clip's `bodyAngle` track and of its `angle` tracks on `P`, with the exact sum as value. Each segment's `interp` is `step` when every term that changes within it is `step`, `ease` when every such term is `ease`, else `linear`; a segment where no term changes keeps the `interp` of the old `bodyAngle` key at its start (`linear` when there is none). The result is exact when the varying terms are all `linear` or all `step`; with `ease` terms (split or mixed) it is exact at the key times only.
  - In a looping clip each term is sampled with the loop rule ([§4.3](04-animation-model.md#43-keys-and-interpolation), wrap segment), and the result's last key takes its `interp` by the same rule from the terms that change across the wrap; exactness is as above, since every term is on its own wrap segment between the result's last key and its first key in the next cycle.
  - A clip with none of these tracks is not changed; a clip with `angle` tracks on `P` but no `bodyAngle` track gains one, appended to its `tracks`. A resulting track with no keys (no key on any term) is left as it was.
  - The new `rootBody` is turned about its own center of mass, not the old one's, so the FK preview keeps the pose and orientation of every body but may place it at another position: the old FK let the new `rootBody` move, the new one pins it. There is no root position channel to carry that offset ([§13](13-out-of-scope.md#13-out-of-scope-for-v1-backlog)); under physics the position comes from contacts anyway.
  - When the new `rootBody` is not connected to the old one (or the old one names no body), there is no path: keys are left unchanged.
  - When the joint graph has cycles, the new spanning tree may make another joint the loop joint, so the FK preview of a cycle can change; physics is unaffected.
- `ragdoll.balance.maxTorque` follows the new `rootBody` through the automatic motor torque, in the same undo step ([§5.6](05-6-hierarchy-assets-problems.md#56-hierarchy-assets-and-problems-panels)); the other balance fields are not changed.

Example: torso `T` (old `rootBody`), joint `hip` with bodyA `T` and bodyB thigh `L`; a clip keys `bodyAngle` 0.1 and `hip` `angle` 0.5 at `t = 0`. After Set as root body on `L`, `P = [hip]`, `s = +1`, so `bodyAngle` becomes 0.6: `L` is at rest + 0.6 as before, and `T`, reached through the reversed `hip` with sign −1 ([§5.1](05-1-modes.md#51-editor-modes)), is at rest + 0.6 − 0.5 = rest + 0.1 as before.

## 2.2 Bodies and shapes
- In the UI a **shape** is what the user draws. A **body** owns one or more shapes (Box2D fixtures).
- Creating a shape creates a new body with that single shape. The body is placed at the shape's center (circle and box center, polygon centroid) with the opposite of the root's angle (0 unless a loaded file stores another), so the shape keeps the orientation it was drawn with on screen; the shape is stored around the body origin (`center` `[0, 0]`, box `angle` 0, polygon vertices relative to the centroid).
- **Group, Ungroup and Split** change which body owns which shapes, in Edit mode only ([§5.1](05-1-modes.md#51-editor-modes)). They work on the **bodies of the selection**: the selected bodies plus the body of every selected shape; other selected objects are ignored. Each operation is one undo step, keeps every shape where it is in the world (sprites included), keeps shape ids, names and fields other than the geometry and sprite placement below (so sprite tracks keep their targets), and then selects shapes, as stated per operation. An operation that would re-express a shape with invalid geometry ([§6.4](06-file-format.md#64-validation)) is unavailable until that shape is fixed.
  - **Group** (Ctrl+G) merges the bodies of the selection into one body with several fixtures. It needs two or more bodies.
    - **Survivor:** `rootBody` when it is one of them, else the first of them in `bodies` order. It keeps its id, name, `position`, `angle`, other fields and place in `bodies`, and its own shapes come first; the shapes of the other bodies follow, body by body in `bodies` order, each body's in fixture order. The other bodies are deleted, with their own fields (`linearDamping`, `angularDamping`, `fixedRotation`, `bullet`): the survivor's apply to the group. `rootBody` never changes.
    - **Placement:** every moved shape is re-expressed in the survivor's frame. With `p`, `θ` the root-local position and angle of its old body, `p_s`, `θ_s` the survivor's, and `Δ = θ − θ_s`, a point `q` of the shape (circle and box `center`, polygon vertices) becomes `R(−θ_s)·(p + R(θ)·q − p_s)`, and a box's `angle` becomes `angle + Δ`. Circles and polygons have no angle of their own (their local frame has angle 0, table below), so their sprite turns instead: `sprite.offset` becomes `R(Δ)·offset` and `sprite.angle` becomes `sprite.angle + Δ`; a box's sprite is unchanged. Computed angles are wrapped to (−π, π].
    - **Joints:** a joint whose `bodyA` and `bodyB` are both merged bodies is **internal**: it is deleted, together with the tracks that target it ([§4.2](04-animation-model.md#42-channels)). Every other joint that references a merged body is **redirected**: that reference becomes the survivor; the anchor, limits, motor and keys stay as they are, since they are relative to the rest pose, which does not move. When `bodyB` is redirected, `aimAxis` becomes `aimAxis + Δ` of its old body, so it points the same way in the world. Two joints that end up between the survivor and the same body are both kept; the later one in `joints` order becomes a loop joint ([§2.4](#24-joints)).
    - **Warning:** when there are internal joints, the editor asks first, listing each one with the tracks and keys that target it; cancelling changes nothing ([§5.6](05-6-hierarchy-assets-problems.md#56-hierarchy-assets-and-problems-panels) confirmation dialog).
    - **Selection:** every shape of the group, in fixture order.
    - Example: body A (`rootBody`, at (0, 0), angle 0, one circle) and body B (at (1, 0), angle π/2, one box with `center` (0, 0), `angle` 0), with joint j (A → B) and joint k (B → C). Grouping A and B keeps A; the box moves to A with `center` (1, 0) and `angle` π/2; j is internal and deleted after the warning; k's `bodyA` becomes A.
  - **Split** (Alt+G) moves selected shapes out of their body. For each body of which some, but not all, shapes are selected, those shapes move together to one **new body**; bodies whose shapes are all selected, and selected bodies, are left alone. It needs one such body.
    - **New body:** id `b_<n>` and name `body_<n>` ([§5.5](05-5-tools.md#55-tools) naming), inserted in `bodies` right after its source body (after the new bodies already made from that source), with the source's `angle` and its other fields (`linearDamping`, `angularDamping`, `fixedRotation`, `bullet`). Its `position` is the average of the moved shapes' centers (circle and box `center`, polygon centroid), root-local. The moved shapes keep their fixture order, and their geometry is shifted by that average in the source's frame; since the angle is the same, box `angle` and sprites do not change.
    - **Joints** stay on the source body, which keeps its id, transform, fields and other shapes; `rootBody` does not change. The new bodies have no joints, so they show as unlinked ([§5.6](05-6-hierarchy-assets-problems.md#56-hierarchy-assets-and-problems-panels)) until joined.
    - **Selection:** the moved shapes, in `bodies` order, then fixture order.
    - Example: a body at (2, 1), angle 0, with circles centered at (−0.5, 0), (0.5, 0) and (0.5, 1). Splitting the last two gives a new body at (2.5, 1.5) whose circles are centered at (0, −0.5) and (0, 0.5).
  - **Ungroup** (Ctrl+Shift+G) splits every body of the selection that has two or more shapes back into one body per shape: its first shape (fixture order) stays, and each other shape is split out alone, as Split does, in fixture order. So each new body sits at its shape's center with the source's angle, and joints stay on the source. It needs one body of the selection with two or more shapes. **Selection:** every shape of the ungrouped bodies, in `bodies` order.
- Grouping replaces the FixedJoint/weld idea. Weld joints are out of scope for v1.
- A body never stays without shapes in the editor: deleting the last shapes of a body deletes the body ([§5.6](05-6-hierarchy-assets-problems.md#56-hierarchy-assets-and-problems-panels)).
- All bodies are dynamic.

Shape types and their **local frame** (the origin and orientation used by the shape's sprite):

| Type | Data | Rules | Local frame |
|---|---|---|---|
| `circle` | `center`, `radius` | `radius > 0` | Origin at `center`, angle 0. |
| `box` | `center`, `width`, `height`, `angle` | `width > 0`, `height > 0` | Origin at `center`, rotated by `angle`. |
| `polygon` | `vertices` | Convex, counter-clockwise, 3–8 vertices (Box2D limit), no degenerate edges. Concave input is rejected on close. Automatic decomposition is backlog. | Origin at the centroid, angle 0. |

## 2.3 Sprites
A shape may have **one sprite**. The sprite is visual only and never affects physics.

| Property | Default | Meaning |
|---|---|---|
| `asset` | — | Sprite asset id, or `null` for no image. |
| `offset` | `[0, 0]` | Vector2 in meters, in the shape's local frame. |
| `angle` | `0` | Radians, relative to the shape's local frame. |
| `scale` | `[1, 1]` | Multiplies the native pixel size. |
| `z` | `0` | Integer draw order **across the whole ragdoll**: higher is drawn on top (e.g. far arm behind the torso, near arm in front). |
| `visible` | `true` | Shows or hides the sprite. |

- The sprite anchor is the texture center (PIXI anchor 0.5, 0.5).
- The sprite's image can be changed by the timeline through the shape's `sprite` channel ([§4.2](04-animation-model.md#42-channels)). Offset, angle, scale and z are the same for every image of that shape.
- **Sprite assets** live in a file-level table (`sprites[]`: `id`, `name`, `src`). `src` is a path **relative to the `.rag.json` file** (e.g. `humanoid/head.png`). The editor imports PNG/WebP/JPEG images. Spritesheets/atlases are handled by the host's texture resolver at runtime ([§7.3](07-ragimporter.md#73-sprites-and-rendering)); editor-side atlas support is backlog.
- Sprites with the same `z` are drawn in `bodies` order, then fixture order, later ones on top.
- **Images in the editor.** The file stores only `src`; image data lives in the editor session, outside the document and the undo history, tied to its sprite asset. Undoing an import or deleting an asset keeps its image, so Redo or Undo brings the asset back with it. New and Load release every image. An asset of a loaded file has no image until one is supplied ([§5.3](05-3-header.md#53-header), Load; not built yet, #158), and its sprites are drawn as placeholders ([§5.4](05-4-viewport.md#54-viewport)).
- Shapes without a sprite are invisible in production, unless the instance was spawned with `debug: true`.

## 2.4 Joints
v1 supports **revolute (hinge) joints** only.

- `bodyA` is normally the **parent**, closer to `rootBody` in the joint tree, and `bodyB` the **child**. The joint's angle, limits, motor and `aimAxis` always describe bodyB relative to bodyA, whichever is the parent. A joint whose bodyA is the child in the tree is a **reversed joint** (after Set as root body, [§2.1](#21-root-the-ragdoll-itself)): it works the same, since the tree, FK and the rotation keys walk the spanning tree with a sign per joint ([§5.1](05-1-modes.md#51-editor-modes)), never `bodyA`. The Hinge tool assigns them on creation ([§5.5](05-5-tools.md#55-tools)): of the two bodies, the one with fewer joints between it and `rootBody` becomes bodyA, counting joints in either direction (a joint connects its two bodies whichever is bodyA); a body not connected to `rootBody` counts as farthest; on a tie, the body earlier in `bodies` order becomes bodyA. Creating a joint never reorients existing ones, and the editor offers no way to swap bodyA and bodyB yet ([§12](12-open-items.md#12-open-items--to-verify), Joint body swap).
- `anchor` is root-local, in rest pose.
- The reference angle is **not stored**: it is derived from the rest pose (`bodyB.angle − bodyA.angle`). A joint angle of 0 therefore always means rest.
- Limits are relative to rest and must satisfy `lower ≤ 0 ≤ upper`, so the rest pose is always valid. The editor draws and edits them from the joint's zero direction, the root's +X at rest ([§5.4](05-4-viewport.md#54-viewport)); it is a display reference only and is not stored.
- `aimAxis` (radians, local to bodyB, default 0 = bodyB's +X) is the direction that counts as "forward" for that limb, e.g. where the head's face or the arm points. It is used by procedural aiming ([§4.8](04-animation-model.md#48-procedural-joint-control)).
- If the joint graph has cycles, joints outside the spanning tree from `rootBody` are flagged as **loop joints**. They are simulated normally but ignored by FK preview.
- **Parent joint and subtree.** A body's **parent joint** links it toward `rootBody`:
  - for a body connected to `rootBody`, it is the joint through which the spanning tree from `rootBody` reaches it; `rootBody` has none, and loop joints are never parent joints;
  - for a body not connected to `rootBody`, it is the first joint in `joints` order that has it as bodyB and another body as bodyA, or none.

  A body's **subtree** is the body itself plus every body whose chain of parent joints leads to it. The Select tool moves and rotates subtrees, carries the subtree of a selected joint's child body (the body it is the parent joint of), and pivots around parent joint anchors ([§5.5](05-5-tools.md#55-tools)).

## 2.5 Collision rules
- **Self-collision:** two shapes of the *same* ragdoll instance collide only if **both** have `selfCollide = true` (default `false`).
- **Connected bodies:** two bodies connected by a joint never collide unless that joint has `collideConnected = true` (default `false`). This applies even when both shapes have `selfCollide`. Box2D enforces it with its own joint check, before any contact filter runs.
- **Other objects:** shapes of different instances, or against the environment, collide according to the normal Box2D filter data, which applies even within one instance: `categoryBits` and `maskBits`, which the user sets per shape, and `groupIndex`, which the file does not store (always 0 at spawn) but a host may set through `rag.shape(name)`.
- RagImporter (and the editor's Simulate mode) reproduces these rules in one of two modes, chosen per world:
  - **Contact filter** (default): RagImporter installs one `Box2D.JSContactFilter` per world, shared by every instance in that world and by the host's bodies. Installing it replaces Box2D's default filtering, so its `ShouldCollide` evaluates, in order: (1) Box2D's default rule, reimplemented: equal non-zero `groupIndex` → collide if positive, else not; otherwise `(maskA & categoryB) ≠ 0 && (maskB & categoryA) ≠ 0`, all bit fields `& 0xffff`; (2) the self-collision rule above, for two shapes of the same instance; (3) the host's predicate, if set. A pair collides only if every step allows it. Installation, the shape registry and host integration are in [§7.5](07-ragimporter.md#75-contact-filter-and-host-integration).
  - **`groupIndex` fallback**, when the build has no `Box2D.JSContactFilter` or the host disables the filter (`RagImporter.configure({ contactFilter: false })`): every shape of an instance gets `groupIndex = −instanceId`, which disables *all* self-collision while instances still collide with each other and with the host. A warning is logged once per `RagDef` that has a shape with `selfCollide = true`.
