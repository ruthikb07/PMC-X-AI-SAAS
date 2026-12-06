/** Positive offsets are east of UTC. Freeze the offset when starting an observation. */
export function fieldDay(
  now = new Date(),
  offsetMinutes = -now.getTimezoneOffset(),
) {
  return {
    day: new Date(now.getTime() + offsetMinutes * 60000)
      .toISOString()
      .slice(0, 10),
    offsetMinutes,
  };
}
