"use client";
import { useState, useEffect, useRef } from "react";
import type { ProjectRole } from "../../../../packages/contracts/roles";
import { guides, related } from "../lib/daily-guide";
import { help } from "../lib/task-help";
import { projectUrl, type Tab } from "../lib/workspace-routes";

export function Appearance() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    try {
      setDark(localStorage.getItem("cos.appearance") === "night");
    } catch {}
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "night" : "day";
  }, [dark]);
  const label = dark ? "Light mode" : "Dark mode";
  return (
    <button
      className="appearance"
      type="button"
      title={label}
      aria-label={label}
      onClick={() => {
        setDark(!dark);
        try {
          localStorage.setItem("cos.appearance", dark ? "day" : "night");
        } catch {}
      }}
    >
      <svg
        width="19"
        height="19"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth="1.8"
        aria-hidden="true"
      >
        {dark ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 1v4m0 14v4M1 12h4m14 0h4M4 4l3 3m10 10 3 3M4 20l3-3M17 7l3-3" />
          </>
        ) : (
          <path d="M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z" />
        )}
      </svg>
    </button>
  );
}

const visible = (el: HTMLElement) =>
  !!el.getClientRects().length && !el.closest("[hidden],[aria-hidden=true]");
function jump(el: HTMLElement) {
  el.scrollIntoView({
    block: "center",
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "instant"
      : "smooth",
  });
  if (el.tabIndex < 0) el.tabIndex = -1;
  el.focus({ preventScroll: true });
}

export default function PageGuide({
  role,
  project,
  tab,
}: {
  role: ProjectRole;
  project: string;
  tab: Tab;
}) {
  const ref = useRef<HTMLElement>(null);
  const [sections, setSections] = useState<
    { label: string; node: HTMLElement }[]
  >([]);
  const [fields, setFields] = useState<HTMLElement[]>([]);
  const [step, setStep] = useState(-1);
  const [focus, setFocus] = useState(false);
  const next = related(tab, role);
  useEffect(() => {
    const owner = ref.current!;
    const root = owner.closest("main")!;
    let frame = 0;
    function inspect() {
      const labels = new Set<string>();
      const elements = [
        ...root.querySelectorAll<HTMLElement>("h2,h3,legend,summary"),
      ];
      const choices = elements.flatMap((node) => {
        const label = node.textContent?.trim();
        if (
          !label ||
          label.length > 84 ||
          node.closest(".page-path,article,tr,[role=dialog]") ||
          labels.has(label) ||
          !visible(node)
        )
          return [];
        labels.add(label);
        return [{ label, node }];
      });
      setSections(choices);
      const all = [
        ...root.querySelectorAll<HTMLElement>(
          "form input:not([type=hidden]):not([readonly]),form textarea,form select",
        ),
      ].filter((x) => visible(x) && !x.matches(":disabled"));
      setFields(all);
    }
    const listener = new MutationObserver((records) => {
      if (records.every((r) => owner.contains(r.target))) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(inspect);
    });
    listener.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["hidden", "open", "disabled"],
    });
    inspect();
    return () => {
      listener.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [tab, project]);
  const [chooseForm, showForms] = useState(false);
  const [form, setForm] = useState<HTMLFormElement | null>(null);
  const forms = [
    ...new Set(
      fields.flatMap((el) => (el.closest("form") ? [el.closest("form")!] : [])),
    ),
  ];
  const within = (container: HTMLFormElement | null) =>
    fields.filter((el) => container?.contains(el));
  const list = within(form);
  function start(which: HTMLFormElement) {
    const first = within(which)[0];
    if (!first) return;
    setForm(which);
    showForms(false);
    setStep(0);
    jump(first);
  }
  function describe(which: HTMLFormElement) {
    return (
      which.getAttribute("aria-label") ||
      which
        .querySelector<HTMLButtonElement>(
          "button[type=submit],button:not([type])",
        )
        ?.textContent?.trim() ||
      which.querySelector("h2,h3,legend")?.textContent ||
      which.querySelector("label")?.textContent?.trim().slice(0, 60) ||
      "Enter details"
    );
  }
  useEffect(() => {
    if (form && !form.isConnected) {
      setForm(null);
      setStep(-1);
    }
  }, [form, fields]);
  const current = list[step];
  useEffect(() => {
    if (!current) return;
    current.classList.add("entry-target");
    return () => current.classList.remove("entry-target");
  }, [current]);
  function guide(i: number) {
    const target = list[i];
    if (target) {
      setStep(i);
      jump(target);
    } else setStep(-1);
  }
  return (
    <nav ref={ref} className="page-path" aria-label="On this page">
      <div className="path-row">
        <strong>{guides[tab]}</strong>
        <div className="path-actions">
          {sections.length > 1 && (
            <select
              aria-label="Go to section"
              value=""
              onChange={(e) => {
                const choice = sections[Number(e.target.value)];
                if (!choice) return;
                if (
                  choice.node.tagName === "SUMMARY" &&
                  choice.node.parentElement instanceof HTMLDetailsElement
                )
                  choice.node.parentElement.open = true;
                jump(choice.node);
              }}
            >
              <option value="" disabled>
                Go to section…
              </option>
              {sections.map(({ label }, i) => (
                <option value={i} key={label} label={label} />
              ))}
            </select>
          )}
          {fields.length > 2 && (
            <button
              type="button"
              onClick={() => {
                if (forms.length === 1) start(forms[0]);
                else {
                  setStep(-1);
                  showForms(!chooseForm);
                }
              }}
            >
              Guide me
            </button>
          )}
          <button
            className="focus-work"
            aria-pressed={focus}
            onClick={() => setFocus(!focus)}
          >
            {focus ? "Show menu" : "Hide menu"}
          </button>
        </div>
      </div>
      <details className="page-guide">
        <summary>How to use this page</summary>
        <p>{help[tab]}</p>
        {next.length > 0 && (
          <div className="next-actions">
            {next.map((x) => (
              <a key={x} href={projectUrl(project, x)}>
                {guides[x]} →
              </a>
            ))}
          </div>
        )}
      </details>
      {chooseForm && forms.length > 1 && (
        <div role="group" aria-label="Choose a form" className="form-choices">
          <strong>What are you doing?</strong>
          {forms.map((item, i) => (
            <button type="button" key={i} onClick={() => start(item)}>
              {describe(item)}
            </button>
          ))}
          <button
            type="button"
            className="quiet"
            onClick={() => showForms(false)}
          >
            Cancel
          </button>
        </div>
      )}
      {current && (
        <div className="field-steps" role="group" aria-label="Guided entry">
          <span aria-live="polite">
            Field {step + 1} of {list.length}
          </span>
          <button disabled={!step} onClick={() => guide(step - 1)}>
            Back
          </button>
          <button onClick={() => guide(step + 1)}>
            {step === list.length - 1 ? "Finish guide" : "Next field"}
          </button>
          <button onClick={() => setStep(-1)}>Exit guide</button>
        </div>
      )}
    </nav>
  );
}
