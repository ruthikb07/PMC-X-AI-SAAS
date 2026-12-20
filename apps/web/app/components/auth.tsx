"use client";
import { useEffect, useState } from "react";
import { request } from "../lib/api-client";
import { Appearance } from "./page-guide";
import { Entry, Field } from "./forms";
export function AccountAuthenticator() {
  const [open, setOpen] = useState(false),
    [enabled, setEnabled] = useState<boolean | null>(null),
    [setup, setSetup] = useState<{
      secret: string;
      backupCodes: string[];
    } | null>(null),
    [err, setErr] = useState("");
  useEffect(() => {
    if (!open) return;
    let live = true;
    request<{ enabled: boolean }>("/v1/security/mfa")
      .then((v) => {
        if (live) setEnabled(v.enabled);
      })
      .catch((e) => {
        if (live) setErr(e.message);
      });
    return () => {
      live = false;
    };
  }, [open]);
  return (
    <details
      onToggle={(e) => {
        const value = e.currentTarget.open;
        setOpen(value);
        if (!value) {
          setSetup(null);
          setEnabled(null);
          setErr("");
        }
      }}
    >
      <summary>Account security</summary>
      {err && <p role="alert">{err}</p>}
      {open &&
        enabled !== null &&
        (enabled ? (
          <Entry
            label="Disable authenticator"
            submit={async ({ code }) => {
              await request("/v1/security/mfa/disable", { code });
              setEnabled(false);
            }}
          >
            <Field label="Fresh authenticator or backup code" name="code" />
          </Entry>
        ) : setup ? (
          <Entry
            label="Enable authenticator"
            submit={async ({ code }) => {
              await request("/v1/security/mfa/verify", { code });
              setEnabled(true);
              setSetup(null);
            }}
          >
            <p>
              Add this setup key to your authenticator:{" "}
              <code>{setup.secret}</code>
            </p>
            <p>Save these single-use backup codes privately.</p>
            <ul>
              {setup.backupCodes.map((v) => (
                <li key={v}>
                  <code>{v}</code>
                </li>
              ))}
            </ul>
            <Field label="Authenticator code" name="code" />
          </Entry>
        ) : (
          <Entry
            label="Set up authenticator"
            submit={async () =>
              setSetup(await request("/v1/security/mfa/enroll", {}))
            }
          >
            <p>Require a second factor when signing in.</p>
          </Entry>
        ))}
    </details>
  );
}
export const badge = (
  <div className="brand">
    <svg
      aria-hidden="true"
      width="34"
      height="38"
      viewBox="0 0 34 38"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M2 12V9L17 1l15 8v3M2 26v3l15 8 15-8v-3" />
      <circle cx="23" cy="19" r="5" />
      <path d="M13 15a5 5 0 1 0 0 8" />
    </svg>
    <span>Construction OS</span>
  </div>
);
export function AuthGate({
  mfaPending,
  load,
  cancel,
  error,
  setError,
}: {
  mfaPending: boolean;
  load: () => Promise<void>;
  cancel: () => void;
  error: string;
  setError: (message: string) => void;
}) {
  const [register, setRegister] = useState(false),
    [recoverMode, setRecoverMode] = useState(false),
    [recoveryMessage, setRecoveryMessage] = useState("");
  if (mfaPending)
    return (
      <main className="entry">
        <section className="access">
          <div className="brand-line">
            {badge}
            <Appearance />
          </div>
          <h1>Verify your sign-in</h1>
          <Entry
            label="Verify sign-in"
            submit={async ({ code }) => {
              await request("/v1/security/mfa/challenge", { code });
              await load();
            }}
          >
            <label>
              Authenticator or backup code
              <input name="code" autoComplete="one-time-code" required />
            </label>
          </Entry>
          <button
            className="quiet"
            onClick={async () => {
              try {
                await request("/api/auth/sign-out", {});
                cancel();
                setError("");
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Cancel sign-in
          </button>
          {error && <p role="alert">{error}</p>}
        </section>
      </main>
    );
  return (
    <main className="entry">
      <section className="access">
        <div className="brand-line">
          {badge}
          <Appearance />
        </div>
        <p className="kicker">Field operations</p>
        {recoverMode ? (
          <>
            <h1>Reset your password</h1>
            <Entry
              label="Request recovery token"
              submit={async ({ email }) => {
                const res = await request<{ message: string }>(
                  "/v1/security/recovery/request",
                  { email },
                );
                setRecoveryMessage(res.message);
              }}
            >
              <Field label="Account email" name="email" type="email" />
            </Entry>
            <Entry
              label="Reset password"
              submit={async (v) => {
                const res = await request<{
                  recovered: boolean;
                  revokedSessions: number;
                }>("/v1/security/recovery/confirm", v);
                setRecoveryMessage(
                  `Password updated (${res.revokedSessions} session(s) revoked). Sign in with your new password.`,
                );
                setRecoverMode(false);
              }}
            >
              <Field label="Recovery token" name="token" minLength={20} />
              <Field
                label="New password"
                name="newPassword"
                type="password"
                minLength={12}
              />
            </Entry>
            {recoveryMessage && <p role="status">{recoveryMessage}</p>}
            <button
              className="quiet"
              type="button"
              onClick={() => {
                setRecoverMode(false);
                setError("");
              }}
            >
              Back to sign in
            </button>
            {error && <p role="alert">{error}</p>}
          </>
        ) : (
          <>
            <h1>{register ? "Create your account" : "Open your workspace"}</h1>
            <Entry
              key={String(register)}
              label={register ? "Create account" : "Sign in"}
              submit={async (v) => {
                setRecoveryMessage("");
                await request(
                  "/api/auth/" + (register ? "sign-up/email" : "sign-in/email"),
                  v,
                );
                await load();
              }}
            >
              {register && <Field label="Full name" name="name" />}
              <Field label="Email" name="email" type="email" />
              <Field
                label="Password"
                name="password"
                type="password"
                minLength={register ? 12 : 1}
              />
            </Entry>
            {recoveryMessage && <p role="status">{recoveryMessage}</p>}
            <button
              className="quiet"
              type="button"
              onClick={() => {
                setRegister(!register);
                setRecoveryMessage("");
                setError("");
              }}
            >
              {register ? "Already registered? Sign in" : "Create an account"}
            </button>
            {!register && (
              <button
                className="quiet"
                type="button"
                onClick={() => {
                  setRecoverMode(true);
                  setError("");
                  setRecoveryMessage("");
                }}
              >
                Forgot password?
              </button>
            )}
            {error && <p role="alert">{error}</p>}
          </>
        )}
      </section>
    </main>
  );
}
