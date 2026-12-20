import { fetchWithUploadRetry } from "../../packages/contracts/upload-retry";
import { publicOrigin } from "../../packages/contracts/public-origin";
// Metro provides this compile-time flag in native bundles.
declare const __DEV__: boolean;

const development = typeof __DEV__ !== "undefined" && __DEV__;
const configured =
  process.env.EXPO_PUBLIC_API_ORIGIN ??
  (development
    ? (process.env.EXPO_PUBLIC_API_URL ??
      (process.env.EXPO_OS === "ios"
        ? "http://127.0.0.1:3210"
        : "http://10.0.2.2:3210"))
    : "");

function normalizeOrigin(input: string) {
  try {
    const url = new URL(input.trim());
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    const local =
      host === "localhost" ||
      host.endsWith(".localhost") ||
      /^127\./.test(host) ||
      ["10.0.2.2", "[::1]", "0.0.0.0"].includes(host);
    if (
      !/^\/*$/.test(url.pathname) ||
      url.search ||
      url.hash ||
      url.username ||
      url.password
    )
      return "";
    if (url.protocol === "https:" && (development || !local)) return url.origin;
    if (development && local && url.protocol === "http:") return url.origin;
  } catch {}
  return "";
}
const apiOrigin = development
  ? normalizeOrigin(configured)
  : publicOrigin(configured);
const configuredWeb = process.env.EXPO_PUBLIC_WEB_ORIGIN;
export const webOrigin = development
  ? normalizeOrigin(configuredWeb ?? apiOrigin)
  : publicOrigin(configuredWeb);
export const origin = webOrigin ? apiOrigin : "";
export const originError =
  "Configure EXPO_PUBLIC_API_ORIGIN and EXPO_PUBLIC_WEB_ORIGIN with valid API and web origins for this build.";
export type Session = { owner: string; token: string; until: number };
export const serviceUnavailable =
  "Construction OS is unreachable. Reconnect and refresh to get the latest data.";
export async function api<T>(
  path: string,
  session: Session | null,
  body?: unknown,
  signal?: AbortSignal,
) {
  if (!origin) throw Error(originError);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  else signal?.addEventListener("abort", cancel, { once: true });
  const deadline = setTimeout(cancel, 20000);
  let res: Response;
  let data;
  try {
    res = await fetchWithUploadRetry(
      origin + path,
      {
        method: body === undefined ? "GET" : "POST",
        headers: {
          Origin: webOrigin,
          "Content-Type": "application/json",
          ...(session ? { Authorization: "Bearer " + session.token } : {}),
        },
        credentials: "omit",
        signal: controller.signal,
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      body,
      fetch,
    );
    data = await res.json().catch(() => null);
    if (controller.signal.aborted && res.ok) throw Error(serviceUnavailable);
  } catch {
    throw Object.assign(Error(serviceUnavailable), {
      code: "NETWORK_UNAVAILABLE",
    });
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener("abort", cancel);
  }
  if (!res.ok || data === null) {
    const error = Object.assign(
      Error(
        data?.message ??
          (res.status === 401
            ? "Sign in again to continue."
            : res.status === 403
              ? "Access to this resource was denied."
              : serviceUnavailable),
      ),
      {
        status: res.status,
        code: data?.code,
      },
    );
    if (session && authenticationFailure(error))
      await authListener?.(session, error);
    throw error;
  }
  return { data: data as T, token: res.headers.get("set-auth-token") };
}

export function authenticationFailure(error: unknown) {
  const response = error as { status?: number; code?: string };
  return response.code === "MFA_REQUIRED"
    ? "mfa"
    : response.status === 401
      ? "expired"
      : null;
}
type AuthListener = (session: Session, error: unknown) => Promise<unknown>;
let authListener: AuthListener | undefined;
export function observeAuthentication(listener: AuthListener) {
  authListener = listener;
  return () => {
    if (authListener === listener) authListener = undefined;
  };
}
