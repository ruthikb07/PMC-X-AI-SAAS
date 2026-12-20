"use client";
import {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  useCallback,
  useLayoutEffect,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Workspace, Project } from "../../../../packages/contracts/views";
import type { ProjectRole } from "../../../../packages/contracts/roles";
import { ApiError, request } from "../lib/api-client";
import {
  projectUrl,
  type Tab,
  type RouteOptions,
} from "../lib/workspace-routes";
import { forgetLocalItems } from "../lib/recovery";
import { AuthGate } from "./auth";

type Memberships = Omit<Workspace, "projects"> & {
  projects: (Omit<Project, "role"> & { role: ProjectRole })[];
};
type Session = {
  ws: Memberships;
  navigate: (
    project: string,
    tab: Tab,
    options?: RouteOptions,
    replace?: boolean,
  ) => void;
  signOut: () => Promise<void>;
  changeMembership: (
    create: () => Promise<{ id: string } | void>,
    tab?: Tab,
  ) => Promise<void>;
  request: typeof request;
  removeProject: (id: string, message: string) => void;
  notice: string;
};
const WorkspaceContext = createContext<Session | null>(null);

export function useWorkspace() {
  const session = useContext(WorkspaceContext);
  if (!session) throw Error("Workspace is unavailable.");
  return session;
}

// Keep membership and authentication alive when Next replaces a section page.
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const path = usePathname();
  if (path === "/delete-account" || path === "/privacy") return <>{children}</>;
  return <AuthenticatedWorkspace>{children}</AuthenticatedWorkspace>;
}
function AuthenticatedWorkspace({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [ws, setWs] = useState<Memberships | null>(null);
  const [busy, setBusy] = useState(true);
  const [mfa, setMfa] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const navigation = useRef(0),
    generation = useRef(0),
    session = useRef(0);
  useLayoutEffect(() => {
    ++navigation.current;
  }, [pathname]);
  const navigate = useCallback<Session["navigate"]>(
    (project, tab, options, replace = false) => {
      ++navigation.current;
      setNotice("");
      const url = projectUrl(project, tab, options);
      // Reserve the history entry during the click. A reload can happen before
      // the App Router's asynchronous transition has fetched its server page.
      if (!replace && window.location.pathname + window.location.search !== url)
        window.history.pushState(null, "", url);
      router.replace(url);
    },
    [router],
  );

  const clear = useCallback((challenge = false) => {
    ++generation.current;
    ++session.current;
    forgetLocalItems();
    setWs(null);
    setError("");
    setMfa(challenge);
    setNotice("");
  }, []);
  const authenticated = useCallback(
    async <T,>(url: string, body?: unknown, signal?: AbortSignal) => {
      const started = session.current;
      try {
        return await request<T>(url, body, signal);
      } catch (e) {
        if (
          started === session.current &&
          e instanceof ApiError &&
          e.status === 401
        )
          clear(e.requiresMfa);
        throw e;
      }
    },
    [clear],
  );
  const load = useCallback(
    async (signal?: AbortSignal) => {
      const attempt = ++generation.current;
      try {
        const next = await request<Memberships>(
          "/v1/workspace",
          undefined,
          signal,
        );
        if (attempt === generation.current) {
          setWs(next);
          setError("");
          setMfa(false);
        }
      } catch (e) {
        if (attempt !== generation.current || signal?.aborted) return;
        if (e instanceof ApiError && e.status === 401) clear(e.requiresMfa);
        else throw e;
      }
    },
    [clear],
  );
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal)
      .catch((e) => setError(e.message))
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => {
      controller.abort();
      ++generation.current;
    };
  }, [load]);

  async function changeMembership(
    create: Parameters<Session["changeMembership"]>[0],
    tab: Tab = "Overview",
  ) {
    const whenStarted = navigation.current;
    const token = session.current;
    const created = await create();
    if (token !== session.current) return;
    const attempt = ++generation.current;
    const next = await authenticated<Memberships>("/v1/workspace");
    if (attempt !== generation.current) return;
    // A late response can update the project list but must not redirect a newer visit.
    if (
      created &&
      whenStarted === navigation.current &&
      next.projects.some((p) => p.id === created.id)
    ) {
      navigate(created.id, tab);
    }
    setWs(next);
  }
  if (busy) return <main aria-live="polite">Opening workspace…</main>;
  if (!ws)
    return (
      <AuthGate
        mfaPending={mfa}
        cancel={() => clear()}
        load={() => load()}
        error={error}
        setError={setError}
      />
    );
  return (
    <WorkspaceContext.Provider
      value={{
        ws,
        navigate,
        changeMembership,
        request: authenticated,
        notice,
        removeProject(id, message) {
          forgetLocalItems(id);
          ++generation.current;
          ++navigation.current;
          setNotice(message);
          router.replace("/");
          setWs(
            (old) =>
              old && {
                ...old,
                projects: old.projects.filter((p) => p.id !== id),
              },
          );
        },
        async signOut() {
          await request("/api/auth/sign-out", {});
          clear();
          router.replace("/");
        },
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}
