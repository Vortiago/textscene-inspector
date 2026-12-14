# A function that runs every frame builds no garbage

- Status: Accepted.

## Context

The previewer draws a frame many times a second. Every object a frame allocates is garbage the next collection must find, and a collection pauses the draw. Measurement of the lit dungeon showed that most per-frame garbage came from a few JavaScript forms that V8 allocates for on each call: an iterator, a closure and the context it captures, a copied array, or a backing store that a shorter `length` frees. Fixes in single modules did not stop new code from using the same forms elsewhere.

## Decision

**The `frame/no-garbage` ESLint rule bans the garbage forms in every function that runs each frame, and a test requires that every such function in another module is marked.**

- A function runs each frame when it is a draw hook (`onBeforeRender`, `onAfterRender`), a frame callback (`useFrame`, `onFrameUpdate`, `onRenderUpdate`, `onObjectUpdate`), a three node `update` method, carries `@perFrame` in its JSDoc, or a function in the same file that one of these reads.
- In those functions the rule reports `for...of`, array destructuring, a nested function, a `bind`, a spread, `new Map`, `new Set`, `new Array`, an array copy (`slice`, `concat`, `flat`, `flatMap`, `map`, `filter`, `toSorted`, `toReversed`, `toSpliced`) and a `length` write. A list shrinks with `truncate`, which pops.
- The rule also reports constructing a three.js `Box2`, `Box3`, `Sphere` or `Frustum`, passing a temporary array literal to `set`, and using a parameter or object literal as the prototype in `Object.create`. Reset an owned bounding volume, write words into the destination and read scene values directly or through a fixed set of fields.
- A `Matrix3` or `Matrix4` from three.js constructed in a local variable each draw also allocates its elements. The rule follows chained methods and conditional branches into the variable. Reuse a scratch matrix when its lifetime ends at the draw. For a uniform that holds the result, compare the input components and replace the result when they change. An edit can change a matrix in place.
- The rule checks local three.js `Vector2`, `Vector3`, `Vector4`, `Color`, `Quaternion` and `Euler` temporaries too. Pass the destination to the calculation or reset a scratch value before use. A vector or rotation returned to the caller or stored on an owner can outlive the draw. Keep those results independent of scratch.
- A frame hook can take a method of a local object. For a static key the rule follows the object literal, including the final return of a local factory called through `useMemo`. A later spread or a dynamic property can replace the method, so the rule leaves that case alone.
- Scheduling `setTimeout` or `setInterval` in a frame callback creates work on every draw even when the callback is reused. Keep a timer with the owner. For a stall check, record the time of the most recent frame and check it when the timer fires.
- A local empty list filled with `push` and read only through its length and indices allocates scratch storage on every draw. Reuse a list and restore its previous depth after each draw, including nested draws. The rule skips lists passed to another function, stored on an object or returned to the caller.
- A local typed array or `DataView` over an existing `.buffer` allocates a wrapper. So does `subarray`, even as a direct argument to an upload. The rule checks local bindings and temporary arguments. Reuse a view while its buffer, byte offset and length remain valid. Read the current bytes through it on every update.
- Typed array constructors, `from` and `of` also allocate when the input is a length or a list of values. The rule checks these temporaries and raw `ArrayBuffer` and `SharedArrayBuffer` allocations. Size scratch storage for the active draw and overwrite it from current inputs. Keep returned snapshots independent of that storage.
- `frameReach.test.mjs` follows imports: a function that per-frame code imports and calls carries `@perFrame`, or `@notPerFrame` with the reason it runs only on a cache miss, a compile or a load.
- `toArray()` without a destination, `Array.from`, `Array.of`, `Object.keys`, `Object.values` and `Object.entries` also build arrays. Pass a kept destination to `toArray`. When checking a record for an own key, use `for...in` with `Object.hasOwn` and stop at the first match.
- `@notPerFrame` stops the reach. The rule reports one that has no reason, and a function that carries both tags.

## Consequences

- The fixes use a few shapes: an index loop, `forEach` with a callback kept at module level, a `with` helper that takes `(draw, arg)` instead of a closure, `useCallback` in a component, a kept scratch array, and a `perObject` memo for an array derived from a key.
- A value type that a function returns by design, such as a `godot/math` result, is not a banned form.
- The rule cannot see a fractional number boxed by a store into a shared object, or by a call that V8 does not inline. Measurement finds those.
