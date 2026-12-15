const SPECIALS =
  'NaN or infinity through a step that the driver simplifies as if neither occurs: x * 0, x - x, x / 0 and float round trips';
const NAN_LANE =
  'a NaN on one side and a number on the other, after a call that Vulkan leaves unbounded or that overflows: a compare entry cannot waive a NaN';
const INTEGER_LANE =
  'a float call feeds an integer or boolean lane, which compares exactly where Vulkan allows a float difference';
const ATAN_ORIGIN = 'atan(y, x) at x = 0 and y = 0, which GLSL leaves undefined';
const INFINITE_LANE =
  'refract overflows to infinity on one side and stays finite on the other, and Vulkan gives its formula no bound';
const DENORMAL_LOG = 'log2 of a denormal argument, where Vulkan gives no bound and the drivers differ';

/** Each program that no call class tolerance covers, by its case name, with its cause. */
export const KNOWN_COMPUTE_DIFFERENCES = {
  'random random-1847-96': SPECIALS,
  'random random-1847-142': NAN_LANE,
  'random random-1847-173': SPECIALS,
  'random random-1847-187': NAN_LANE,
  'random random-1847-188': NAN_LANE,
  'random random-1847-189': NAN_LANE,
  'random random-1847-190': SPECIALS,
  'random random-1847-208': SPECIALS,
  'random random-1847-217': NAN_LANE,
  'random random-1847-229': SPECIALS,
  'random random-1847-230': NAN_LANE,
  'random random-1847-231': NAN_LANE,
  'random random-1847-317': NAN_LANE,
  'random random-1847-370': SPECIALS,
  'random random-1847-376': NAN_LANE,
  'random random-1847-391': NAN_LANE,
  'random random-1847-464': INTEGER_LANE,
  'random random-1847-700': INTEGER_LANE,
  'random random-1847-752': NAN_LANE,
  'random random-1847-762': ATAN_ORIGIN,
  'random random-1847-772': NAN_LANE,
  'random random-1847-790': NAN_LANE,
  'random random-1847-794': NAN_LANE,
  'random random-1847-850': SPECIALS,
  'random random-1847-854': NAN_LANE,
  'random random-1847-867': SPECIALS,
  'random random-1847-927': INFINITE_LANE,
  'random random-1847-992': DENORMAL_LOG,
  'random random-1847-1008': NAN_LANE,
  'random random-1847-1009': NAN_LANE,
  'random random-1847-1078': INTEGER_LANE,
  'random random-1847-1187': SPECIALS,
  'random random-1847-1260': SPECIALS,
  'random random-1847-1265': SPECIALS,
  'random random-1847-1393': INTEGER_LANE,
  'random random-1847-function-33': INTEGER_LANE,
  'random random-1847-function-96': INTEGER_LANE,
};
