"use client";
import type { ScreenProps } from "../lib/workspace-routes";
export default function Activity({ overview: data }: ScreenProps) {
  return (
    <section>
      <h2>Project history</h2>
      {data.audit.map((a) => (
        <div className="event" key={a.seq}>
          <time>{new Date(a.at).toLocaleString()}</time>
          <strong>{a.action.replace(".", " ")}</strong>
          <span>
            {a.actor} · revision {a.revision}
          </span>
        </div>
      ))}
    </section>
  );
}
