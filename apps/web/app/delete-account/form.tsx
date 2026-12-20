"use client";
import { useState, useRef, type FormEvent } from "react";
import { deleteOwnAccount } from "../../../../packages/contracts/delete-account";
export default function DeletionForm() {
  const [message, setMessage] = useState(""),
    [done, setDone] = useState(false),
    [busy, setBusy] = useState(false);
  const active = useRef(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (active.current) return;
    const form = e.currentTarget,
      data = new FormData(form);
    active.current = true;
    setBusy(true);
    setMessage("");
    try {
      await deleteOwnAccount({
        origin: "",
        email: String(data.get("email")).trim(),
        password: String(data.get("password")),
        factor: String(data.get("factor") ?? ""),
      });
      form.reset();
      setDone(true);
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  if (done)
    return (
      <p role="status">
        Your account has been deleted and your sessions revoked.
      </p>
    );
  return (
    <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
      <label>
        Account email{" "}
        <input type="email" name="email" autoComplete="username" required />
      </label>
      <label>
        Current password{" "}
        <input
          type="password"
          name="password"
          autoComplete="current-password"
          required
        />
      </label>
      <label>
        Authenticator or backup code (if enrolled){" "}
        <input name="factor" autoComplete="one-time-code" />
      </label>
      <label>
        <input type="checkbox" required /> I understand this permanently deletes
        my account and revokes access to my projects.
      </label>
      <button className="btn-3d-danger" type="submit" disabled={busy}>
        {" "}
        {busy ? "Deleting…" : "Permanently delete my account"}{" "}
      </button>
      {message && <p role="alert">{message}</p>}
    </form>
  );
}
