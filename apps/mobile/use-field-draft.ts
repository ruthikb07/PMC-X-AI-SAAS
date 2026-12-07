import { useRef, useState } from "react";
import type { Saved } from "./store";

export function useFieldDraft<D>(
  initial: D,
  row: Saved | undefined,
  save: (draft: D, queue: boolean) => Promise<void>,
) {
  const [d, setDraft] = useState(initial),
    latest = useRef(initial),
    write = useRef(Promise.resolve()),
    working = useRef(false);
  const [busy, setBusy] = useState(false),
    [msg, say] = useState(row?.message || (row ? "Draft saved on device" : ""));
  const locked = !!row && row.state !== "draft";
  async function edit(patch: Partial<D>) {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setDraft(next);
    say("Saving draft…");
    write.current = save(next, false);
    await write.current;
    if (latest.current === next) say("Draft saved on device");
  }
  function change(patch: Partial<D>) {
    if (!working.current && !locked)
      void edit(patch).catch((e) => say(e.message));
  }
  async function run(fn: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      say((e as Error).message);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  return { d, latest, write, busy, locked, msg, edit, change, run };
}
