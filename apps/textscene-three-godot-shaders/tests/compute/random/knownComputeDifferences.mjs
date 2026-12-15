const SEED = 1847;

const caseNames = (...indices) => indices.map((index) => `random random-${SEED}-${index}`);

/** The programs of seed 1847 that no call class tolerance covers, by the cause of the difference. */
const PROGRAMS_BY_CAUSE = {
  'NaN or infinity through a step that the driver simplifies as if neither occurs: x * 0, x - x, x / 0, a float to integer conversion out of range':
    caseNames(96, 173, 190, 229, 370, 867, 1187, 1260, 1265),
  'a NaN on one side and a number on the other, after a bounded call that overflows, where its bound ends':
    caseNames(188, 189, 752, 790, 794),
  'the float bits of a bounded call feed an integer lane, where no bound in ULPs applies': caseNames(464),
  'atan(y, x) at x = 0 and y = 0, which GLSL leaves undefined': caseNames(762),
  'log2 of a denormal argument, where Vulkan gives no bound and the drivers differ': caseNames(992),
};

const KNOWN_NAMES = new Set(Object.values(PROGRAMS_BY_CAUSE).flat());

export const isKnownComputeDifference = (name) => KNOWN_NAMES.has(name);
