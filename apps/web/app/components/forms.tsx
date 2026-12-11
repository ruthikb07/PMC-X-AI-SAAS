"use client";
import { useState, type ReactNode, type FormEvent } from "react";
import type { Named } from "../../../../packages/contracts/views";
type Fields = Record<string, string>;
export function Entry({
  title,
  children,
  submit,
  label,
}: {
  title?: string;
  children: ReactNode;
  submit: (v: Fields) => Promise<void>;
  label: string;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function run(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setError("");
    try {
      await submit(Object.fromEntries(new FormData(form)) as Fields);
      form.reset();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={run}>
      {title && <h3>{title}</h3>}
      {children}
      {error && <p role="alert">{error}</p>}
      <button disabled={busy}>{busy ? "Saving…" : label}</button>
    </form>
  );
}
export function Field({
  name,
  label,
  type = "text",
  ...rest
}: {
  name: string;
  label: string;
  type?: string;
  minLength?: number;
  step?: string;
  min?: string;
}) {
  return (
    <label>
      {label}
      <input required name={name} type={type} {...rest} />
    </label>
  );
}
export function Choice({
  name,
  label,
  items,
}: {
  name: string;
  label: string;
  items: Named[];
}) {
  return (
    <label>
      {label}
      <select aria-label={label} required name={name} defaultValue="">
        <option value="" disabled>
          Select {label.toLowerCase()}
        </option>
        {items.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
    </label>
  );
}
