const COUNTS = Symbol.for('textscene.exportCaseCounts');

/** The running cases, and the exports called outside one, as in a `beforeAll` or a table of rows. */
const counts = (globalThis[COUNTS] ??= { running: new Set(), outsideCases: new Set() });

const addTo = (meta, id) => {
  if (!meta.calledExports.includes(id)) meta.calledExports.push(id);
};

function recordCall(id) {
  // Concurrent cases share the thread, so a call credits each of them.
  if (counts.running.size === 0) counts.outsideCases.add(id);
  for (const meta of counts.running) addTo(meta, id);
}

/** A case reads what a call before it returned, so each later case of the file counts that call. */
export function startCase(meta) {
  meta.calledExports = [...counts.outsideCases];
  counts.running.add(meta);
}

export const endCase = (meta) => counts.running.delete(meta);

const isObject = (value) => (typeof value === 'object' && value !== null) || typeof value === 'function';

/** What `memo` or `forwardRef` returns: an object that React names by `$$typeof`. */
const isComponentObject = (value) => typeof value === 'object' && value !== null && '$$typeof' in value;

/** The value of an export that records as `id` each call, construction, static call and `instanceof`. */
export function countedExport(id, value) {
  if (!isObject(value)) return value;
  const countedMembers = new Map();
  const counted = new Proxy(value, {
    apply(target, self, args) {
      recordCall(id);
      return Reflect.apply(target, self, args);
    },
    construct(target, args, newTarget) {
      recordCall(id);
      return Reflect.construct(target, args, newTarget === counted ? target : newTarget);
    },
    get(target, key) {
      // `instanceof` reads this first: a test of a thrown error class builds none itself.
      if (key === Symbol.hasInstance) recordCall(id);
      const member = Reflect.get(target, key);
      // React calls the function that `memo(forwardRef(…))` holds two levels down.
      if (isComponentObject(member) && !isFixedProperty(target, key))
        return countedOnce(member, () => countedExport(id, member));
      // `mix.call` and `mix.bind` reach the `apply` trap by themselves.
      if (typeof member !== 'function' || key in Function.prototype || isFixedProperty(target, key))
        return member;
      return countedOnce(member, () => countedMethod(member, target));
    },
  });
  const countedOnce = (member, count) => {
    if (!countedMembers.has(member)) countedMembers.set(member, count());
    return countedMembers.get(member);
  };
  // A private static field exists on the class alone, not on its proxy.
  const countedMethod = (method, target) =>
    new Proxy(method, {
      apply(_, self, args) {
        recordCall(id);
        return Reflect.apply(method, self === counted ? target : self, args);
      },
    });
  return counted;
}

/** A proxy must return a frozen property as it is. */
function isFixedProperty(target, key) {
  const property = Reflect.getOwnPropertyDescriptor(target, key);
  return !!property && !property.configurable && !property.writable;
}
