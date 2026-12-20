"use client";
import { useEffect, useState } from "react";

// Panels stay mounted so changing tasks preserves partially entered work.
export function useTaskChoice(initial: string) {
  const [choice, choose] = useState<string | null>(null);
  useEffect(() => {
    try {
      if (location.hash || sessionStorage.getItem("cos.fullMenu") === "yes")
        choose("all");
    } catch {
      /* The focused view works with storage disabled. */
    }
  }, []);
  const selected = choice ?? initial;
  return {
    show: (key: string) => selected === "all" || selected === key,
    choose: (key: string) => {
      if (selected !== "all") choose(key);
    },
    picker: (items: Record<string, [string, string]>) => (
      <div className="task-choice">
        <div role="group" aria-label="Choose a task">
          {Object.entries(items).map(([key, [label]]) => (
            <button
              type="button"
              key={key}
              aria-pressed={selected === key}
              onClick={() => choose(key)}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={selected === "all"}
            onClick={() => choose("all")}
          >
            Show everything
          </button>
        </div>
        {selected !== "all" && <p>{items[selected]?.[1]}</p>}
      </div>
    ),
  };
}
export function useReviewTarget(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const id = location.hash.slice(1);
    if (!/^(bill|request|purchase)-[a-f0-9-]{36}$/.test(id)) return;
    const target = document.getElementById(id);
    if (target) {
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "start" });
    }
  }, [ready]);
}
