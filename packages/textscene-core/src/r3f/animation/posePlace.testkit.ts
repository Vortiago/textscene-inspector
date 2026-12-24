import { PosePlace } from './posePlace';

/** The place of a pose that is drawn now. */
export function newPlace(): PosePlace {
  const place = new PosePlace();
  place.renew();
  return place;
}
