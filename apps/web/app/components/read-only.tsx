"use client";
import { useEffect, useState } from "react";
import type { Drawing } from "../../../../packages/contracts/views";
import type { ScreenProps } from "../lib/workspace-routes";

// These endpoints return smaller read models without repository or planning access.
type Props = Pick<ScreenProps, "project" | "request">;
function useRead<T>({ project, request }: Props, path: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    request<T>("/v1/projects/" + project + path, undefined, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [project, request, path]);
  return { data, error };
}
export function IssuedDrawings(props: Props) {
  const { data, error } = useRead<Drawing[]>(
    props,
    "/documents?includePdf=true",
  );
  return (
    <section>
      <h2>Issued drawings</h2>
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p role="status">Loading drawings…</p>
      ) : !data.length ? (
        <p>No drawings issued yet.</p>
      ) : (
        data.map((d) => (
          <article className="task" key={d.id + "/" + d.revision}>
            <h3>{d.name}</h3>
            <p>Revision {d.revision}</p>
            <a
              href={`/v1/projects/${props.project}/documents/${d.id}/${d.revision}`}
              rel="noreferrer"
              target="_blank"
            >
              Open drawing ↗
            </a>
          </article>
        ))
      )}
    </section>
  );
}
type Schedule = {
  activities: { code: string; name: string; duration: number }[];
  dates: { code: string; earlyStart: string; earlyFinish: string }[];
  finish: string | null;
};
export function ClientSchedule(props: Props) {
  const { data, error } = useRead<Schedule>(props, "/activity-network");
  return (
    <section>
      <h2>Activity schedule</h2>
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p role="status">Loading schedule…</p>
      ) : !data.activities.length ? (
        <p>No activities scheduled yet.</p>
      ) : (
        <>
          <h3>Calculated finish · {data.finish}</h3>
          {data.activities.map((a) => {
            const date = data.dates.find((d) => d.code === a.code);
            return (
              <article className="task" key={a.code}>
                <h3>
                  {a.code} · {a.name}
                </h3>
                <p>
                  {date?.earlyStart} – {date?.earlyFinish} · {a.duration}{" "}
                  working days
                </p>
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}
