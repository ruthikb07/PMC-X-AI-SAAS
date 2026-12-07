import type { Drawing } from "./views.ts";
export type RevisionScope = "current" | "historical" | "all";
export type DocumentAudience = "project" | "procurement" | "all";
export interface DocumentSearchPage {
  results: (Drawing & {
    issuer: string;
    audience: "project" | "procurement";
    current_revision: number;
    media_type: string;
    page_count: number | null;
  })[];
  next: string | null;
  asOf: string;
}
