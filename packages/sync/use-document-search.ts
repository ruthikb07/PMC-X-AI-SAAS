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
    [error, setError] = useState("");
  const generation = useRef(0),
    applied = useRef(initialDocumentFilters);
  const run = useCallback(
    async (filters: DocumentFilters, cursor?: string) => {
      const seq = ++generation.current;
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
              }
            : { cache: "no-store" },
        );
        if (!response.ok)
          throw Error(
            response.status === 403 ||
              response.status === 404 ||
              response.status === 401
              ? "Document access unavailable."
              : "Document search failed. Try again.",
          );
        const next: DocumentSearchPage = await response.json();
        if (seq === generation.current)
          setPage((prev) =>
            cursor && prev
              ? { ...next, results: [...prev.results, ...next.results] }
              : next,
          );
      } catch (e) {
        if (seq === generation.current) {
          setPage(null);
          setError((e as Error).message);
        }
      } finally {
        if (seq === generation.current) setLoading(false);
      }
    },
    [base, token],
  );
  useEffect(() => {
    void run(initialDocumentFilters);
    return () => {
      generation.current++;
    };
  }, [run]);
  return {
    page,
    loading,
    error,
    search: (filters: DocumentFilters) => run(filters),
    refresh: () => run(applied.current),
    more: () => {
      if (page?.next && !loading) return run(applied.current, page.next);
    },
  };
}
