import { useEffect, useRef, useState } from "react";
import type { ScreenProps } from "../lib/workspace-routes";
import { ApiError } from "../lib/api-client";
import styles from "./project-email.module.css";

type Person = { id: string; name: string };
type Photo = { name: string; type: string; data: string; size: number };
function readPhoto(file: File) {
  return new Promise<Photo>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve({
        name: file.name,
        type: file.type,
        data: String(reader.result).split(",")[1],
        size: file.size,
      });
    reader.onerror = reader.onabort = () =>
      reject(Error("Could not read this photo. Choose it again."));
    reader.readAsDataURL(file);
  });
}

export function ProjectEmail({
  project,
  request,
  expectedSender,
}: Pick<ScreenProps, "project" | "request"> & { expectedSender: string }) {
  const base = "/v1/projects/" + project + "/email";
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const launch = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [local, setLocal] = useState(false);
  const [people, setPeople] = useState<Person[]>([]);
  const [selected, select] = useState<Person[]>([]);
  const [search, filter] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [step, setStep] = useState<"edit" | "review" | "captured">("edit");
  const [operation, setOperation] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [canCorrect, setCanCorrect] = useState(false);
  useEffect(
    () =>
      setLocal(["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)),
    [],
  );
  useEffect(() => {
    if (dialog.current?.open) heading.current?.focus();
  }, [step]);
  if (!local) return null;

  async function refresh() {
    setBusy("Loading project members…");
    setError("");
    try {
      const list = await request<Person[]>(base + "/recipients");
      setPeople(list);
      const available = selected.filter((s) => list.some((p) => p.id === s.id));
      if (available.length !== selected.length) {
        select(available);
        setError(
          "A member is no longer available. Review the recipients again.",
        );
      }
    } catch {
      setPeople([]);
      setError(
        "Could not load project members. Check your connection and project access, then refresh.",
      );
    } finally {
      setBusy("");
    }
  }

  async function add(files: File[]) {
    if (!files.length) return;
    setError("");
    if (
      files.some(
        (f) =>
          !["image/jpeg", "image/png"].includes(f.type) ||
          !f.size ||
          f.name.length > 150,
      )
    )
      return setError(
        "Choose JPEG or PNG photos with names up to 150 characters.",
      );
    if (
      files.length + photos.length > 6 ||
      [...photos, ...files].reduce((sum, f) => sum + f.size, 0) > 4000000
    )
      return setError("Choose up to 6 photos totalling 4 MB or less.");
    setBusy("Preparing previews…");
    try {
      const next = photos.concat(await Promise.all(files.map(readPhoto)));
      if (new Set(next.map((p) => p.data)).size !== next.length)
        return setError("This photo is already attached.");
      setPhotos(next);
    } catch {
      setError("Could not read a photo. Choose it again.");
    } finally {
      setBusy("");
    }
  }

  async function capture() {
    if (busy) return;
    setCanCorrect(false);
    setBusy("Saving a local copy…");
    setError("");
    try {
      const result = await request<{ status: string; id: string }>(base, {
        operation,
        expectedSender,
        recipientIds: selected.map((p) => p.id),
        subject: subject.trim(),
        message: message.trim(),
        photos: photos.map(({ name, type, data }) => ({ name, type, data })),
      });
      if (result?.status !== "captured" || !result.id) throw Error();
      setStep("captured");
      setOperation("");
      setUncertain(false);
      setPhotos([]);
      select([]);
      setSubject("");
      setMessage("");
      filter("");
    } catch (e) {
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
        setError(e.message);
        // Corrections retain the operation. A committed first request will
        // conflict with changed content instead of making a second copy.
        setCanCorrect(e.status === 400 || e.status === 403);
      } else {
        setUncertain(true);
        setError(
          "Capture unconfirmed. Retry the same message to check for a saved copy.",
        );
      }
    } finally {
      setBusy("");
    }
  }

  const choices = people.filter(
    (p) =>
      !selected.some((s) => s.id === p.id) &&
      p.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const editing = step === "edit";
  function personName(p: Person) {
    return (
      p.name +
      (people.some((q) => q.id !== p.id && q.name === p.name)
        ? " · " + p.id.slice(-6)
        : "")
    );
  }
  return (
    <>
      <button
        className="quiet"
        ref={launch}
        aria-haspopup="dialog"
        onClick={() => {
          dialog.current?.showModal();
          if (step === "captured") setStep("edit");
          if (step !== "review" && !busy) void refresh();
        }}
      >
        Email <span aria-hidden="true">→</span>
      </button>
      <dialog
        className={styles.sheet}
        ref={dialog}
        aria-labelledby="email-title"
        onClose={() => launch.current?.focus()}
      >
        <div className={styles.top}>
          <h2 id="email-title" ref={heading} tabIndex={-1}>
            {editing
              ? "Project email"
              : step === "review"
                ? "Review email"
                : "Local copy saved"}
          </h2>
          <button className="quiet" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
        {step === "captured" ? (
          <p role="status">Captured locally. No email was sent.</p>
        ) : (
          <>
            <p>
              Local capture only. No email will be sent. Unsubmitted edits stay
              on this page until you leave or reload.
            </p>
            <fieldset disabled={!!busy}>
              {editing && (
                <>
                  <label>
                    Search project members
                    <input
                      type="search"
                      ref={searchInput}
                      value={search}
                      onChange={(e) => filter(e.target.value)}
                    />
                  </label>
                  <button className="quiet" onClick={refresh}>
                    Refresh members
                  </button>
                  <div className={styles.choices}>
                    {choices.map((p) => (
                      <button
                        className="quiet"
                        disabled={selected.length >= 30}
                        key={p.id}
                        onClick={() => {
                          select([...selected, p]);
                          filter("");
                          searchInput.current?.focus();
                        }}
                      >
                        Add {personName(p)}
                      </button>
                    ))}
                    {!busy && !choices.length && !error && (
                      <p role="status">
                        {people.length
                          ? "No other matches."
                          : "No other members in this project."}
                      </p>
                    )}
                  </div>
                </>
              )}
              <strong>To ({selected.length}/30)</strong>
              {selected.map((p) => (
                <div key={p.id} className={styles.row}>
                  <span>{personName(p)}</span>
                  {editing && (
                    <button
                      className="quiet"
                      aria-label={"Remove " + personName(p)}
                      onClick={() => {
                        select(selected.filter((s) => s.id !== p.id));
                        searchInput.current?.focus();
                      }}
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
              {editing ? (
                <>
                  <label>
                    Subject
                    <input
                      maxLength={160}
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                    />
                  </label>
                  <label>
                    Message
                    <textarea
                      rows={5}
                      maxLength={5000}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                    />
                  </label>
                  <label>
                    Photos (JPEG or PNG, up to 6, 4 MB total)
                    <input
                      type="file"
                      ref={fileInput}
                      accept="image/jpeg,image/png"
                      multiple
                      onChange={(e) => {
                        void add(Array.from(e.target.files ?? []));
                        e.target.value = "";
                      }}
                    />
                  </label>
                </>
              ) : (
                <>
                  <strong>{subject.trim()}</strong>
                  <div style={{ whiteSpace: "pre-wrap" }}>{message.trim()}</div>
                </>
              )}
              {photos.map((p, i) => (
                <div className={styles.row} key={i}>
                  <img
                    width={72}
                    height={60}
                    alt={"Preview of " + p.name}
                    src={"data:" + p.type + ";base64," + p.data}
                  />
                  <span>{p.name}</span>
                  {editing && (
                    <button
                      className="quiet"
                      aria-label={
                        "Remove " +
                        p.name +
                        (photos.some((q) => q !== p && q.name === p.name)
                          ? " (" + (i + 1) + ")"
                          : "")
                      }
                      onClick={() => {
                        setPhotos(photos.filter((q) => q !== p));
                        fileInput.current?.focus();
                      }}
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
            </fieldset>
            <div role="status">{busy}</div>
            {uncertain && canCorrect && (
              <p role="status">
                The first capture is still unconfirmed. You can edit this draft
                and refresh members. If a copy was already saved, changes will
                be rejected.
              </p>
            )}
            <div className={styles.actions}>
              {error && <p role="alert">{error}</p>}
              {editing ? (
                <button
                  className="btn-3d-primary"
                  disabled={!!busy}
                  onClick={() => {
                    if (
                      !selected.length ||
                      !subject.trim() ||
                      !message.trim() ||
                      !people.length
                    )
                      return setError(
                        "Select a current project member and enter a subject and message.",
                      );
                    if (!operation) setOperation(crypto.randomUUID());
                    setStep("review");
                    setError("");
                  }}
                >
                  Review email
                </button>
              ) : (
                <>
                  <button
                    className="quiet"
                    disabled={!!busy || (uncertain && !canCorrect)}
                    onClick={() => {
                      setError("");
                      setStep("edit");
                    }}
                  >
                    Edit
                  </button>
                  <button
                    className="btn-3d-primary"
                    disabled={!!busy}
                    onClick={capture}
                  >
                    {uncertain ? "Retry capture" : "Capture locally"}
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
