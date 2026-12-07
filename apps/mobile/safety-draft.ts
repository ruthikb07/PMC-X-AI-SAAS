import {
  safetyObservation,
  type SafetyRegister,
} from "../../packages/contracts/safety-observations";
import type { z } from "zod";

type Observation = z.infer<typeof safetyObservation>;
export type SafetyDraft = Omit<Observation, "severity"> & {
  severity: Observation["severity"] | "";
};

export function observedTime(now: Date, offset = -now.getTimezoneOffset()) {
  const local = new Date(now.getTime() + offset * 60000)
    .toISOString()
    .slice(0, 19);
  const minutes = Math.abs(offset);
  return (
    local +
    (offset < 0 ? "-" : "+") +
    String(Math.floor(minutes / 60)).padStart(2, "0") +
    ":" +
    String(minutes % 60).padStart(2, "0")
  );
}

export function safetyPayload(draft: SafetyDraft, now = Date.now()) {
  const result = safetyObservation.safeParse(draft);
  if (!result.success)
    throw Error(
      "Enter the observed hazard, immediate action, severity, location, work package and observation time with its UTC offset.",
    );
  if (Date.parse(result.data.observedAt) > now)
    throw Error("The observation time is in the future.");
  return result.data;
}

export function fieldSafetyRegister(register: SafetyRegister): SafetyRegister {
  // Keep office-wide records and member directories out of persistent field snapshots.
  const records = register.manager
    ? register.records.filter((r) => r.mine || r.own)
    : register.records;
  const ids = new Set(records.map((r) => r.id));
  return {
    ...register,
    manager: false,
    records,
    members: [],
    documents: [],
    events: register.events.filter((e) => ids.has(e.observation_id)),
  };
}
