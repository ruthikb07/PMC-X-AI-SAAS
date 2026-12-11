"use client";
import { useEffect, useRef } from "react";
import { navGroups, canOpen, type Tab } from "../lib/workspace-routes";
import type { ProjectRole } from "../../../../packages/contracts/roles";
import { AccountAuthenticator, badge } from "./auth";
import { useWorkspace } from "./workspace-context";

export default function Sidebar({
  project,
  role,
  tab,
  setError,
}: {
  project: string;
  role: ProjectRole;
  tab: Tab;
  setError: (message: string) => void;
}) {
  const { ws, signOut, navigate } = useWorkspace();
  const selected = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (window.matchMedia("(max-width: 680px)").matches)
      selected.current?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [tab]);
  return (
    <aside>
      {badge}
      <div className="rail-label">Workspace</div>
      <nav aria-label="Workspace modules">
        {navGroups.map((group) => {
          const visible = group.items.filter((item) => canOpen(role, item));
          if (!visible.length) return null;
          return (
            <details key={group.label} open className="nav-group">
              <summary>{group.label}</summary>
              <div className="nav-items">
                {visible.map(({ label, icon }) => (
                  <button
                    key={label}
                    ref={label === tab ? selected : null}
                    aria-current={tab === label ? "page" : undefined}
                    onClick={() => {
                      navigate(project, label);
                    }}
                  >
                    <i aria-hidden="true">{icon}</i>
                    {label}
                  </button>
                ))}
              </div>
            </details>
          );
        })}
      </nav>
      <div className="profile">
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
