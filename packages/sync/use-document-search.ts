import { useCallback, useEffect, useRef, useState } from "react";
import type {
  DocumentSearchPage,
  DocumentAudience,
  RevisionScope,
} from "../contracts/document-search.ts";

export type DocumentFilters = {
  text: string;
  status: RevisionScope;
  audience: DocumentAudience;
  folderId?: string;
  classification?: string;
};
export const initialDocumentFilters: DocumentFilters = {
  text: "",
  status: "all",
  audience: "project",
};
export function useDocumentSearch(base: string, token?: string) {
  const [page, setPage] = useState<DocumentSearchPage | null>(null),
    [loading, setLoading] = useState(true),
    [denied, setDenied] = useState(false),
    [error, setError] = useState("");
  const generation = useRef(0),
    applied = useRef(initialDocumentFilters),
    inflight = useRef<AbortController | null>(null);
  const run = useCallback(
    async (filters: DocumentFilters, cursor?: string) => {
      const seq = ++generation.current;
      inflight.current?.abort();
      const controller =
        typeof AbortController !== "undefined" ? new AbortController() : null;
      inflight.current = controller;
      if (!cursor) {
        applied.current = filters;
        setPage(null);
      }
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({
          text: filters.text,
          status: filters.status,
          audience: filters.audience,
          limit: "20",
        });
        if (filters.folderId) params.set("folderId", filters.folderId);
        if (filters.classification)
          params.set("classification", filters.classification);
        if (cursor) params.set("cursor", cursor);
        const response = await fetch(
          base + "/search?" + params.toString(),
          token
            ? {
                headers: { Authorization: "Bearer " + token },
                credentials: "omit",
                ...(controller ? { signal: controller.signal } : {}),
              }
            : {
                cache: "no-store",
                ...(controller ? { signal: controller.signal } : {}),
              },
        );
        if (!response.ok) {
          const unavailable = [401, 403, 404].includes(response.status);
          if (unavailable && seq === generation.current) setDenied(true);
          throw Error(
            unavailable
              ? "Document access unavailable."
              : "Document search failed. Try again.",
          );
        }
        const next: DocumentSearchPage = await response.json();
        if (seq === generation.current) {
          setDenied(false);
          setPage((prev) =>
            cursor && prev
              ? { ...next, results: [...prev.results, ...next.results] }
              : next,
          );
        }
      } catch (e) {
        if (controller?.signal.aborted) return;
        if (seq === generation.current) {
          setPage(null);
          setError((e as Error).message);
        }
      } finally {
        if (seq === generation.current && !controller?.signal.aborted)
          setLoading(false);
      }
    },
    [base, token],
  );
  useEffect(() => {
    void run(initialDocumentFilters);
    return () => {
      generation.current++;
      inflight.current?.abort();
    };
  }, [run]);
  return {
    page,
    denied,
    loading,
    error,
    search: (filters: DocumentFilters) => run(filters),
    refresh: () => run(applied.current),
    more: () => {
      if (page?.next && !loading) return run(applied.current, page.next);
    },
  };
}
