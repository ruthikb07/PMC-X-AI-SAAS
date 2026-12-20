"use client";
import { useEffect, useRef, useState } from "react";
import type { WorkspaceHub } from "../lib/workspace-hubs";
import type { Tab } from "../lib/workspace-routes";
import { guides } from "../lib/daily-guide";
import { matches } from "./module-strip";

const groups: Record<WorkspaceHub["name"], string> = {
  "Control Tower": "Projects & people",
  Planning: "Plan work",
  Commercial: "Money",
  Procurement: "Materials",
  "Vault & QA": "Files & quality",
  Field: "On site",
};

export default function WorkFinder({
  hubs,
  open,
  ask,
}: {
  ask?: (question: string) => void;
  hubs: WorkspaceHub[];
  open: (tab: Tab) => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const searching = !!query.trim();
  const results = searching
    ? matches(hubs, query)
    : hubs.filter((h) => h.name === group);
  const first = results[0]?.items[0];
  function show() {
    setQuery("");
    setGroup("");
    modal.current?.showModal();
    field.current?.focus();
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        e.key.toLowerCase() === "k" &&
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        show();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  function choose(tab: Tab) {
    modal.current?.close();
    open(tab);
  }
  return (
    <>
      <button
        type="button"
        className="work-launch"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+k Meta+k"
        onClick={show}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <circle cx="10" cy="10" r="7" />
          <path d="m15 15 6 6" />
        </svg>
        Find work<kbd aria-hidden="true">Ctrl K</kbd>
      </button>
      <dialog
        ref={modal}
        className="work-finder"
        aria-labelledby="finder-title"
        onClose={() => {
          setQuery("");
          setGroup("");
        }}
      >
        <div className="finder-title">
          <h2 id="finder-title">What do you want to do?</h2>
          <button
            type="button"
            aria-label="Close search"
            onClick={() => modal.current?.close()}
          >
            ×
          </button>
        </div>
        <input
          ref={field}
          type="search"
          maxLength={2000}
          placeholder="Try “record a delivery”"
          aria-label="Search tasks and tools"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setGroup("");
          }}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.nativeEvent.isComposing &&
              first &&
              searching
            ) {
              event.preventDefault();
              choose(first.label);
            }
          }}
        />
        {!searching && (
          <div className="finder-groups">
            {hubs.map((h) => (
              <button
                type="button"
                key={h.name}
                aria-pressed={group === h.name}
                onClick={() => setGroup(group === h.name ? "" : h.name)}
              >
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d={h.icon} />
                </svg>
                {groups[h.name]}
              </button>
            ))}
          </div>
        )}
        {searching && !first && (
          <p role="status">
            No matching tasks. Try a shorter phrase or clear your search to
            browse.
          </p>
        )}
        {searching && ask && (
          <button
            className="finder-ask"
            type="button"
            onClick={() => {
              modal.current?.close();
              ask(query.trim());
            }}
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M10 3l2.2 7L19 12l-6.8 2.1L10 21l-2.3-6.9L1 12l6.7-2zM19 1v6m-3-3h6" />
            </svg>
            Ask AI about this
          </button>
        )}
        {first && (
          <div className="finder-results" key={group + query}>
            {results.flatMap((h) =>
              h.items.map(({ label }) => (
                <button key={label} type="button" onClick={() => choose(label)}>
                  <span>
                    {guides[label]}
                    <small>{label}</small>
                  </span>
                  <span aria-hidden="true">→</span>
                </button>
              )),
            )}
          </div>
        )}
      </dialog>
    </>
  );
}
