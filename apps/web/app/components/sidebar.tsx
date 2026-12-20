"use client";
import { useState, useEffect } from "react";
import type { ProjectRole } from "../../../../packages/contracts/roles";
import { projectUrl, type Tab } from "../lib/workspace-routes";
import type { WorkspaceHub } from "../lib/workspace-hubs";
import { AccountAuthenticator, badge } from "./auth";
import { useWorkspace } from "./workspace-context";
import ModuleStrip from "./module-strip";

export default function Sidebar({
  project,
  hubs,
  tab,
  role,
  setError,
}: {
  project: string;
  hubs: WorkspaceHub[];
  tab: Tab;
  role: ProjectRole;
  setError: (message: string) => void;
}) {
  const { ws, signOut, navigate } = useWorkspace();
  const [full, setFull] = useState(false);
  const [account, setAccount] = useState(false);
  useEffect(() => {
    try {
      setFull(sessionStorage.getItem("cos.fullMenu") === "yes");
    } catch {
      /* Private browsing may disable storage. */
    }
  }, []);
  function toggle() {
    setFull(!full);
    try {
      sessionStorage.setItem("cos.fullMenu", full ? "no" : "yes");
    } catch {
      /* This visit still works. */
    }
  }
  function open(label: Tab) {
    navigate(project, label);
  }
  return (
    <aside>
      <div className="brand-line">
        {badge}
        <button
          className="quiet account-toggle"
          aria-expanded={account}
          onClick={() => setAccount(!account)}
        >
          Account
        </button>
      </div>
      {project && (
        <>
          <div className="tool-controls">
            <button
              className="menu-choice"
              aria-controls="project-tools"
              aria-expanded={full}
              onClick={toggle}
            >
              <svg
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" />
              </svg>
              {full ? "Simple menu" : "All tools"}
            </button>
          </div>
          <ModuleStrip
            hubs={hubs}
            role={role}
            tab={tab}
            full={full}
            open={open}
          />
          {!full && (
            <div className="departments">
              <p className="kicker">Work areas</p>
              <nav className="hub-list" aria-label="Workspace hubs">
                {hubs
                  .filter((hub) =>
                    hub.items.some((i) => i.label !== "Overview"),
                  )
                  .map((hub) => (
                    <a
                      key={hub.name}
                      href={projectUrl(project, hub.entry.label)}
                      onClick={(event) => {
                        if (
                          event.metaKey ||
                          event.ctrlKey ||
                          event.shiftKey ||
                          event.altKey
                        )
                          return;
                        event.preventDefault();
                        open(hub.entry.label);
                      }}
                    >
                      <svg
                        aria-hidden="true"
                        width="19"
                        height="19"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d={hub.icon} />
                      </svg>
                      {hub.name}
                    </a>
                  ))}
              </nav>
            </div>
          )}
        </>
      )}
      <div className="profile" data-expanded={account}>
        <strong>{ws.user.name}</strong>
        <small>{ws.user.email}</small>
        <AccountAuthenticator key={ws.user.id} />
        <button
          className="quiet"
          onClick={async () => {
            try {
              await signOut();
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          Sign out
        </button>
      </div>
    </aside>
  );
}
