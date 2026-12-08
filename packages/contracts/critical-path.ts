export type DependencyType = "FS" | "SS" | "FF" | "SF";
export type DependencyLink = {
  code: string;
  type: DependencyType;
  lag: number;
};
export type ActivityInput = {
  code: string;
  earliest_start: string;
  duration: number;
  predecessors: string[];
  dependency_links?: DependencyLink[];
  calendar_code: string;
  calendar_revision: number;
};
export function normalizeDependencyLinks(
  activity: Pick<ActivityInput, "predecessors" | "dependency_links">,
): DependencyLink[] {
  if (activity.dependency_links && activity.dependency_links.length > 0) {
    return activity.dependency_links
      .map((l) => ({ code: l.code, type: l.type, lag: Number(l.lag) }))
      .sort(
        (a, b) =>
          a.code.localeCompare(b.code) ||
          a.type.localeCompare(b.type) ||
          a.lag - b.lag,
      );
  }
  return [...activity.predecessors]
    .sort()
    .map((code) => ({ code, type: "FS" as const, lag: 0 }));
}
export function formatDependencyLabel(link: DependencyLink): string {
  if (link.type === "FS" && link.lag === 0) return link.code;
  const lagText =
    link.lag === 0
      ? ""
      : link.lag > 0
        ? " +" + link.lag + "d"
        : " " + link.lag + "d";
  return `${link.code} (${link.type}${lagText})`;
}
export function formatActivityDependencies(
  activity: Pick<ActivityInput, "predecessors" | "dependency_links">,
): string {
  const links = normalizeDependencyLinks(activity);
  return links.length ? links.map(formatDependencyLabel).join(", ") : "";
}
export type CalendarInput = {
  code: string;
  revision: number;
  working_days: number[];
  exceptions: { date: string; working: boolean }[];
};
export type ActivityDates = {
  code: string;
  earlyStart: string;
  earlyFinish: string;
  lateStart: string;
  lateFinish: string;
  float: number;
  drivesFinish: boolean;
  drivers: string[];
};
const millis = 86400000;
const ordinal = (iso: string) => Date.parse(iso) / millis;
export function calendarDayVariance(baseline: string, scheduled: string) {
  return ordinal(scheduled) - ordinal(baseline);
}
const minDay = ordinal("0001-01-01"),
  maxDay = ordinal("9999-12-31");
const iso = (day: number) => new Date(day * millis).toISOString().slice(0, 10);
// 1970-01-05 is Monday. rank(day) counts working dates strictly before day, relative to this anchor.
class WorkCalendar {
  private week: number[] = [0];
  private exceptions: { day: number; correction: number }[] = [];
  constructor(input: CalendarInput) {
    const week = new Set(input.working_days);
    for (let d = 1; d <= 7; d++)
      this.week.push(this.week[d - 1] + Number(week.has(d)));
    let correction = 0;
    for (const e of [...input.exceptions].sort((a, b) =>
      a.date.localeCompare(b.date),
    )) {
      const day = ordinal(e.date),
        weekday = ((((day - 4) % 7) + 7) % 7) + 1;
      correction += Number(e.working) - Number(week.has(weekday));
      this.exceptions.push({ day, correction });
    }
  }
  rank(day: number) {
    const offset = day - 4,
      wholeWeeks = Math.floor(offset / 7),
      rest = offset - wholeWeeks * 7;
    let low = 0,
      high = this.exceptions.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (this.exceptions[mid].day < day) low = mid + 1;
      else high = mid;
    }
    return (
      wholeWeeks * this.week[7] +
      this.week[rest] +
      (low ? this.exceptions[low - 1].correction : 0)
    );
  }
  // Find the working date with the requested zero-based working-day index.
  at(index: number) {
    if (index < this.rank(minDay) || index >= this.rank(maxDay + 1))
      throw Error("Schedule dates fall outside years 0001 through 9999.");
    let low = minDay,
      high = maxDay;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (this.rank(mid + 1) <= index) low = mid + 1;
      else high = mid;
    }
    return low;
  }
}
export function calculateNetwork(
  activities: ActivityInput[],
  calendars: CalendarInput[],
) {
  const calendarsByKey = new Map(
    calendars.map((c) => [c.code + "/" + c.revision, new WorkCalendar(c)]),
  );
  const nodes = new Map(
    activities.map((activity) => {
      const calendar = calendarsByKey.get(
        activity.calendar_code + "/" + activity.calendar_revision,
      );
      if (!calendar)
        throw Error(
          "Calendar revision is unavailable for " + activity.code + ".",
        );
      const links = normalizeDependencyLinks(activity);
      const uniquePreds = [...new Set(links.map((l) => l.code))];
      return [
        activity.code,
        {
          activity,
          calendar,
          links,
          remaining: uniquePreds.length,
          uniqueSuccs: [] as string[],
          outgoing: [] as { target: string; link: DependencyLink }[],
          drivers: [] as string[],
          earlyStart: 0,
          earlyFinish: 0,
          lateStart: 0,
          lateFinish: 0,
          drivesFinish: false,
        },
      ];
    }),
  );
  for (const node of nodes.values()) {
    const seenPreds = new Set<string>();
    for (const link of node.links) {
      const earlier = nodes.get(link.code);
      if (!earlier) throw Error("Missing predecessor " + link.code + ".");
      earlier.outgoing.push({ target: node.activity.code, link });
      if (!seenPreds.has(link.code)) {
        seenPreds.add(link.code);
        earlier.uniqueSuccs.push(node.activity.code);
      }
    }
  }
  const sorted = [...nodes.values()].filter((n) => !n.remaining);
  let finish = minDay;
  for (let index = 0; index < sorted.length; index++) {
    const n = sorted[index],
      a = n.activity,
      workSpan = Math.max(1, a.duration);
    let startIndex = n.calendar.rank(ordinal(a.earliest_start));
    for (const link of n.links) {
      const p = nodes.get(link.code)!;
      let reqStart: number;
      if (link.type === "FS") {
        reqStart =
          n.calendar.rank(p.earlyFinish + Number(a.duration > 0)) + link.lag;
      } else if (link.type === "SS") {
        reqStart = n.calendar.rank(p.earlyStart) + link.lag;
      } else if (link.type === "FF") {
        reqStart = n.calendar.rank(p.earlyFinish) + link.lag - workSpan + 1;
      } else {
        // SF: successor finishes on or after predecessor start + lag
        reqStart = n.calendar.rank(p.earlyStart) + link.lag - workSpan + 1;
      }
      if (reqStart > startIndex) {
        startIndex = reqStart;
        n.drivers = [];
      }
      if (reqStart === startIndex && !n.drivers.includes(link.code))
        n.drivers.push(link.code);
    }
    n.earlyStart = n.calendar.at(startIndex);
    n.earlyFinish = n.calendar.at(startIndex + workSpan - 1);
    finish = Math.max(finish, n.earlyFinish);
    for (const key of n.uniqueSuccs) {
      const next = nodes.get(key)!;
      if (--next.remaining === 0) sorted.push(next);
    }
  }
  if (sorted.length !== activities.length)
    throw Error("Activity dependencies contain a cycle.");
  for (let index = sorted.length - 1; index >= 0; index--) {
    const n = sorted[index],
      workSpan = Math.max(1, n.activity.duration);
    let maxFinishIdx = n.calendar.rank(finish + 1) - 1;
    let maxStartIdx = maxFinishIdx - workSpan + 1;
    for (const { target, link } of n.outgoing) {
      const s = nodes.get(target)!;
      if (link.type === "FS") {
        const shiftedDate = s.calendar.at(
          s.calendar.rank(s.lateStart) - link.lag,
        );
        const boundFinishDay = shiftedDate - Number(s.activity.duration > 0);
        const boundFinishIdx = n.calendar.rank(boundFinishDay + 1) - 1;
        maxStartIdx = Math.min(maxStartIdx, boundFinishIdx - workSpan + 1);
      } else if (link.type === "SS") {
        const shiftedDate = s.calendar.at(
          s.calendar.rank(s.lateStart) - link.lag,
        );
        const boundStartIdx = n.calendar.rank(shiftedDate + 1) - 1;
        maxStartIdx = Math.min(maxStartIdx, boundStartIdx);
      } else if (link.type === "FF") {
        const shiftedDate = s.calendar.at(
          s.calendar.rank(s.lateFinish) - link.lag,
        );
        const boundFinishIdx = n.calendar.rank(shiftedDate + 1) - 1;
        maxStartIdx = Math.min(maxStartIdx, boundFinishIdx - workSpan + 1);
      } else {
        // SF: predecessor start <= shifted successor lateFinish
        const shiftedDate = s.calendar.at(
          s.calendar.rank(s.lateFinish) - link.lag,
        );
        const boundStartIdx = n.calendar.rank(shiftedDate + 1) - 1;
        maxStartIdx = Math.min(maxStartIdx, boundStartIdx);
      }
    }
    n.lateStart = n.calendar.at(maxStartIdx);
    n.lateFinish = n.calendar.at(maxStartIdx + workSpan - 1);
    if (n.earlyFinish === finish) n.drivesFinish = true;
    if (n.drivesFinish)
      for (const pred of n.drivers) nodes.get(pred)!.drivesFinish = true;
  }
  const dates: ActivityDates[] = sorted.map((n) => ({
    code: n.activity.code,
    earlyStart: iso(n.earlyStart),
    earlyFinish: iso(n.earlyFinish),
    lateStart: iso(n.lateStart),
    lateFinish: iso(n.lateFinish),
    float: n.calendar.rank(n.lateStart) - n.calendar.rank(n.earlyStart),
    drivesFinish: n.drivesFinish,
    drivers: n.drivers,
  }));
  return { finish: dates.length ? iso(finish) : null, dates };
}
