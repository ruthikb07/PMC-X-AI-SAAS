import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateNetwork,
  type ActivityInput,
  type CalendarInput,
} from "../packages/contracts/critical-path.ts";
const weekday: CalendarInput = {
  code: "STD",
  revision: 1,
  working_days: [1, 2, 3, 4, 5],
  exceptions: [{ date: "2027-03-15", working: false }],
};
function activity(
  code: string,
  duration: number,
  predecessors: string[] = [],
  earliest_start = "2027-03-12",
): ActivityInput {
  return {
    code,
    duration,
    predecessors,
    earliest_start,
    calendar_code: "STD",
    calendar_revision: 1,
  };
}
test("holiday, tied finish drivers, end-of-day milestones and shorter parallel work", () => {
  const { dates, finish } = calculateNetwork(
    [
      activity("END", 0, ["A", "B", "C"]),
      activity("A", 2),
      activity("B", 2),
      activity("C", 1),
    ],
    [weekday],
  );
  assert.equal(finish, "2027-03-16");
  const end = dates.find((a) => a.code === "END")!;
  assert.deepEqual(end.drivers, ["A", "B"]);
  assert.equal(end.earlyStart, finish);
  const short = dates.find((a) => a.code === "C")!;
  assert.equal(short.float, 1);
  assert.equal(short.drivesFinish, false);
  assert.deepEqual(
    dates.filter((a) => a.drivesFinish).map((a) => a.code),
    ["A", "B", "END"],
  );
});
test("forward and backward dates match exhaustive feasible assignments on mixed calendars", () => {
  const calendars = [
    weekday,
    { ...weekday, code: "ACCESS", working_days: [1, 3, 5], exceptions: [] },
  ];
  const work = [
    activity("A", 2),
    { ...activity("B", 1, ["A"]), calendar_code: "ACCESS" },
    activity("C", 0, ["B"]),
    activity("D", 1, [], "2027-03-22"),
  ];
  const computed = calculateNetwork(work, calendars);
  assert.equal(computed.finish, "2027-03-22");
  // Enumerate every feasible assignment ending by the project finish using civil dates directly.
  const allDates = Array.from(
    { length: 11 },
    (_, i) => "2027-03-" + String(i + 12),
  );
  const slots = work.map((a) => {
    const cal = calendars.find((c) => c.code === a.calendar_code)!;
    const days = allDates.filter(
      (d) =>
        cal.exceptions.find((e) => e.date === d)?.working ??
        cal.working_days.includes(new Date(d).getUTCDay() || 7),
    );
    return days.flatMap((start, i) => {
      const end = days[i + Math.max(1, a.duration) - 1];
      return end && start >= a.earliest_start ? [{ start, end }] : [];
    });
  });
  const ranges = work.map(() => ({
    starts: new Set<string>(),
    ends: new Set<string>(),
  }));
  function enumerate(assigned: { start: string; end: string }[]) {
    const i = assigned.length;
    if (i === work.length) {
      assigned.forEach((x, j) => {
        ranges[j].starts.add(x.start);
        ranges[j].ends.add(x.end);
      });
      return;
    }
    for (const slot of slots[i])
      if (
        work[i].predecessors.every((p) => {
          const end = assigned[work.findIndex((a) => a.code === p)].end;
          return work[i].duration ? end < slot.start : end <= slot.start;
        })
      )
        enumerate([...assigned, slot]);
  }
  enumerate([]);
  work.forEach((a, i) => {
    const row = computed.dates.find((d) => d.code === a.code)!,
      starts = [...ranges[i].starts].sort(),
      ends = [...ranges[i].ends].sort();
    assert.deepEqual(
      [row.earlyStart, row.earlyFinish, row.lateStart, row.lateFinish],
      [starts[0], ends[0], starts.at(-1), ends.at(-1)],
    );
  });
});
test("release constraints, leap days and invalid networks", () => {
  assert.deepEqual(calculateNetwork([], []), { finish: null, dates: [] });
  const tasks = [
    activity("A", 1, [], "2028-02-29"),
    activity("B", 0, ["A"], "2028-03-02"),
  ];
  const result = calculateNetwork(tasks, [weekday]);
  assert.equal(result.dates[0].earlyFinish, "2028-02-29");
  assert.deepEqual(result.dates[1].drivers, []);
  assert.equal(result.dates[0].drivesFinish, false);
  assert.throws(
    () =>
      calculateNetwork(
        [activity("A", 1, ["B"]), activity("B", 0, ["A"])],
        [weekday],
      ),
    /cycle/,
  );
  assert.throws(
    () => calculateNetwork([activity("A", 1, ["MISSING"])], [weekday]),
    /Missing predecessor/,
  );
  assert.throws(
    () => calculateNetwork([activity("A", 2, [], "9999-12-31")], [weekday]),
    /outside/,
  );
  assert.equal(
    calculateNetwork([activity("A", 1, [], "0001-01-01")], [weekday]).finish,
    "0001-01-01",
  );
});

test("FS, SS, FF and SF relationship types with positive/negative lags match exhaustive schedules", () => {
  // Calendar STD has 2027-03-12 (Fri), 2027-03-15 (Mon HOLIDAY), 2027-03-16 (Tue), 2027-03-17 (Wed), 2027-03-18 (Thu), 2027-03-19 (Fri), 2027-03-22 (Mon), 2027-03-23 (Tue)
  const withLinks = (
    code: string,
    duration: number,
    dependency_links: {
      code: string;
      type: "FS" | "SS" | "FF" | "SF";
      lag: number;
    }[],
    earliest_start = "2027-03-12",
  ): ActivityInput => ({
    code,
    duration,
    predecessors: [...new Set(dependency_links.map((l) => l.code))],
    dependency_links,
    earliest_start,
    calendar_code: "STD",
    calendar_revision: 1,
  });

  const network = [
    withLinks("A", 2, []), // Working days: Mar 12 (idx 0), Mar 16 (idx 1)
    withLinks("B", 2, [{ code: "A", type: "SS", lag: 1 }]), // Starts >= A start + 1 wd = idx 1 (Mar 16..Mar 17)
    withLinks("C", 1, [{ code: "A", type: "FS", lag: 1 }]), // Starts >= A finish + 1 + 1 wd = Mar 17 + 1 = Mar 18 (idx 3)
    withLinks("D", 2, [{ code: "B", type: "FF", lag: 2 }]), // Finishes >= B finish (idx 2) + 2 = idx 4 (Mar 19), so D = idx 3..4 (Mar 18..Mar 19)
    withLinks("E", 1, [{ code: "D", type: "SF", lag: 3 }]), // Finishes >= D start (idx 3) + 3 = idx 6 (Mar 23), E(1d) = Mar 23..23
  ];
  const calc = calculateNetwork(network, [weekday]);
  assert.equal(calc.finish, "2027-03-23");
  const byCode = new Map(calc.dates.map((d) => [d.code, d]));
  assert.equal(byCode.get("A")!.earlyStart, "2027-03-12");
  assert.equal(byCode.get("A")!.earlyFinish, "2027-03-16");
  assert.equal(byCode.get("A")!.float, 0);
  assert.equal(byCode.get("B")!.earlyStart, "2027-03-16");
  assert.equal(byCode.get("B")!.earlyFinish, "2027-03-17");
  assert.equal(byCode.get("B")!.float, 0);
  assert.equal(byCode.get("C")!.earlyStart, "2027-03-18");
  assert.equal(byCode.get("C")!.float, 3);
  assert.equal(byCode.get("D")!.earlyStart, "2027-03-18");
  assert.equal(byCode.get("D")!.earlyFinish, "2027-03-19");
  assert.equal(byCode.get("D")!.float, 0);
  assert.equal(byCode.get("E")!.earlyStart, "2027-03-23");
  assert.equal(byCode.get("E")!.earlyFinish, "2027-03-23");
  assert.equal(byCode.get("E")!.drivesFinish, true);

  // Verify negative lag (FS -1 lead) against exact slots
  const leadCalc = calculateNetwork(
    [
      withLinks("X", 3, []), // Mar 12, 16, 17
      withLinks("Y", 2, [{ code: "X", type: "FS", lag: -1 }]), // Next after 17 is 18; -1 wd = Mar 17 -> Mar 17..18
    ],
    [weekday],
  );
  const y = leadCalc.dates.find((d) => d.code === "Y")!;
  assert.equal(y.earlyStart, "2027-03-17");
  assert.equal(y.earlyFinish, "2027-03-18");
  const x = leadCalc.dates.find((d) => d.code === "X")!;
  assert.equal(x.lateFinish, "2027-03-17");
  assert.equal(x.float, 0);
});
