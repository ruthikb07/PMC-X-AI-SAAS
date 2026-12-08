import type { Drawing } from "./views.ts";
export type RevisionScope = "current" | "historical" | "all";
export type DocumentAudience = "project" | "procurement" | "all";
export type DocumentClassification =
  | "general"
  | "drawing"
  | "work_instruction"
  | "specification"
  | "submittal"
  | "commercial";
export interface DocumentSearchPage {
  results: (Drawing & {
    issuer: string;
    audience: "project" | "procurement";
    current_revision: number;
    media_type: string;
    page_count: number | null;
    folder_id?: string | null;
    folder_code?: string | null;
    folder_name?: string | null;
    classification?: DocumentClassification | null;
    discipline?: string | null;
    tags?: string[] | null;
    managers_only?: boolean | null;
    controlled_copy_count?: number | null;
  })[];
  next: string | null;
  asOf: string;
}
