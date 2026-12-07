"use client";
import { useState } from "react";
export default function PdfPages({
  path,
  pages,
  name,
}: {
  path: string;
  pages: number;
  name: string;
}) {
  const [open, setOpen] = useState(false),
    [page, setPage] = useState(1),
    [zoom, setZoom] = useState(false),
    [loaded, setLoaded] = useState("");
  const source = path + "/pages/" + page;
  return (
    <>
      <button
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setLoaded("");
          setZoom(false);
        }}
      >
        {open ? "Close PDF" : "View PDF"}
      </button>
      {open && (
        <section aria-label={name + " PDF viewer"}>
          <div className="record-actions">
            <button
              disabled={page === 1}
              onClick={() => {
                setPage(page - 1);
                setLoaded("");
              }}
            >
              Previous page
            </button>
            <span aria-live="polite">
              Page {page} of {pages}
            </span>
            <button
              disabled={page === pages}
              onClick={() => {
                setPage(page + 1);
                setLoaded("");
              }}
            >
              Next page
            </button>
            <button aria-pressed={zoom} onClick={() => setZoom(!zoom)}>
              {zoom ? "Fit page" : "Enlarge page"}
            </button>
          </div>
          {!loaded && <p role="status">Loading page…</p>}
          {loaded === "error" && (
            <p role="alert">
              Page unavailable. Refresh the register to check access.
            </p>
          )}
          <div style={{ maxWidth: "100%", overflow: "auto" }}>
            <img
              key={source}
              src={source}
              alt={name + " · Page " + page}
              style={{
                display: loaded === "error" ? "none" : "block",
                maxWidth: zoom ? "none" : "100%",
                height: "auto",
              }}
              onLoad={() => setLoaded("ready")}
              onError={() => setLoaded("error")}
            />
          </div>
        </section>
      )}
      <a href={path} download>
        Download original PDF
      </a>
    </>
  );
}
