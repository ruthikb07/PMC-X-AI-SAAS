"use client";
import { useRef, useState, type KeyboardEvent } from "react";
import type { ActivityNetworkData } from "./activity-network";
import { formatActivityDependencies } from "../../../packages/contracts/critical-path";

const dayLength = 86_400_000;
const ordinal = (date: string) => Date.parse(date) / dayLength;
const iso = (day: number) =>
  new Date(day * dayLength).toISOString().slice(0, 10);
const shortDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
type Interval = { earlyStart: string; earlyFinish: string; duration: number };

function Mark({
  item,
  start,
  span,
  baseline = false,
}: {
  item: Interval;
  start: number;
  span: number;
  baseline?: boolean;
}) {
  const first = ordinal(item.earlyStart),
    last = ordinal(item.earlyFinish);
  if (last < start || first >= start + span) return null;
  const milestone = item.duration === 0;
  const left = milestone ? first - start + 0.5 : Math.max(first - start, 0);
  const width = Math.min(last + 1, start + span) - Math.max(first, start);
  return (
    <span
      aria-hidden="true"
      className={[
        "timeline-mark",
        baseline ? "approved" : "current",
        milestone ? "milestone" : "",
      ].join(" ")}
      data-start={item.earlyStart}
      data-finish={item.earlyFinish}
      style={{
        left: (100 * left) / span + "%",
        width: milestone ? undefined : (100 * width) / span + "%",
      }}
    />
  );
}
export default function ScheduleTimeline({
  data,
}: {
  data: ActivityNetworkData;
}) {
  const [scale, setScale] = useState(0),
    [anchor, setAnchor] = useState<number | null>(null);
  const [code, setCode] = useState(""),
    [overlay, setOverlay] = useState("latest");
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const activities = new Map(data.activities.map((a) => [a.code, a]));
  const approved = data.baselines.filter((b) => b.status === "approved");
  const version =
    overlay === "latest"
      ? approved[0]
      : approved.find((b) => String(b.version) === overlay);
  const frozen = new Map(version?.activities.map((a) => [a.code, a]));
  if (!data.dates.length) return null;
  const selected = data.dates.find((d) => d.code === code) ?? data.dates[0];
  const activity = activities.get(selected.code)!;
  let first = ordinal(selected.earlyStart),
    last = ordinal(selected.earlyFinish);
  for (const item of [...data.dates, ...frozen.values()]) {
    first = Math.min(first, ordinal(item.earlyStart));
    last = Math.max(last, ordinal(item.earlyFinish));
  }
  const span = scale || last - first + 1;
  const start = scale
    ? Math.max(
        first,
        Math.min(
          anchor ?? ordinal(selected.earlyStart),
          Math.max(first, last - span + 1),
        ),
      )
    : first;
  const end = Math.min(start + span - 1, ordinal("9999-12-31"));
  const length = end - start + 1;
  const tickCount = Math.min(length, 4);
  const ticks = Array.from(
    { length: tickCount },
    (_, i) =>
      start + Math.round((i * (length - 1)) / Math.max(1, tickCount - 1)),
  );
  function select(index: number) {
    const item = data.dates[index];
    setCode(item.code);
    if (
      scale &&
      (ordinal(item.earlyFinish) < start || ordinal(item.earlyStart) > end)
    )
      setAnchor(ordinal(item.earlyStart));
  }
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = {
      ArrowDown: Math.min(index + 1, data.dates.length - 1),
      ArrowUp: Math.max(index - 1, 0),
      Home: 0,
      End: data.dates.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    select(next);
    buttons.current[next]?.focus();
  }
  const pinned = frozen.get(selected.code);
  return (
    <section className="timeline" aria-label="Gantt timeline">
      <header>
        <h3>Project timeline</h3>
        <span>
          {iso(start)} – {iso(end)}
        </span>
      </header>
      <div className="timeline-controls">
        <label>
          Time scale
          <select
            value={scale}
            onChange={(e) => {
              setAnchor(ordinal(selected.earlyStart));
              setScale(Number(e.target.value));
            }}
          >
            <option value={0}>Entire project</option>
            <option value={7}>7 days</option>
            <option value={28}>28 days</option>
          </select>
        </label>
        {approved.length > 0 && (
          <label>
            Approved overlay
            <select
              value={overlay}
              onChange={(e) => setOverlay(e.target.value)}
            >
              <option value="latest">Latest approved</option>
              <option value="none">None</option>
              {approved.map((b) => (
                <option key={b.version} value={b.version}>
                  V{b.version} · {b.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {!!scale && (
          <div className="timeline-pages">
            <button
              type="button"
              disabled={start <= first}
              onClick={() => setAnchor(start - scale)}
            >
              Earlier
            </button>
            <button
              type="button"
              disabled={end >= last}
              onClick={() => setAnchor(start + scale)}
            >
              Later
            </button>
          </div>
        )}
      </div>
      <div className="timeline-axis" aria-hidden="true">
        <span>Activity</span>
        <div>
          {ticks.map((t, i) => (
            <time
              key={t}
              style={{
                left: (100 * (t - start + 0.5)) / length + "%",
                transform:
                  i === 0
                    ? "none"
                    : i === ticks.length - 1
                      ? "translateX(-100%)"
                      : "translateX(-50%)",
              }}
            >
              {shortDate.format(t * dayLength)}
            </time>
          ))}
        </div>
      </div>
      <div className="timeline-list" aria-label="Timeline activities">
        {data.dates.map((d, i) => {
          const a = activities.get(d.code)!,
            prior = frozen.get(d.code);
          return (
            <button
              key={d.code}
              ref={(el) => {
                buttons.current[i] = el;
              }}
              type="button"
              className={"timeline-row" + (d.drivesFinish ? " driving" : "")}
              aria-pressed={d.code === selected.code}
              aria-label={a.code + " · " + a.name}
              onKeyDown={(e) => navigate(e, i)}
              onClick={() => select(i)}
            >
              <span className="timeline-label">
                <strong>{a.code}</strong>
                <span>{a.name}</span>
              </span>
              <span className="timeline-track">
                <Mark
                  item={{ ...d, duration: a.duration }}
                  start={start}
                  span={length}
                />
                {prior && (
                  <Mark item={prior} start={start} span={length} baseline />
                )}
              </span>
            </button>
          );
        })}
      </div>
      <div className="timeline-legend">
        <span>Current</span>
        <span>Drives finish</span>
        <span>◆ Milestone</span>
        {version && <span>Approved V{version.version}</span>}
      </div>
      <div className="timeline-detail" aria-live="polite">
        <strong>
          {selected.code} · {activity.name}
        </strong>
        <span>
          {selected.earlyStart} – {selected.earlyFinish} ·{" "}
          {activity.duration === 0
            ? "Milestone"
            : activity.duration + " working days"}{" "}
          · {selected.float} {selected.float === 1 ? "day" : "days"} of float
          {selected.drivesFinish ? " · Drives project finish" : ""}
        </span>
        <span>
          Predecessors · {formatActivityDependencies(activity) || "None"}
        </span>
        {pinned && (
          <span>
            Approved V{version!.version} · {pinned.earlyStart} –{" "}
            {pinned.earlyFinish}
          </span>
        )}
      </div>
    </section>
  );
}
