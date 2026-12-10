// Metro provides this compile-time flag in native bundles.
declare const __DEV__: boolean;

export const origin = (process.env.EXPO_PUBLIC_API_URL ?? "").replace(
  /\/$/,
  "",
);
export type Session = { owner: string; token: string; until: number };
export const serviceUnavailable =
  "Construction OS is unreachable. Reconnect and refresh to get the latest data.";
export async function api<T>(
  path: string,
  session: Session | null,
  body?: unknown,
  signal?: AbortSignal,
) {
  if (
    !origin ||
    (!origin.startsWith("https://") &&
      !(
        __DEV__ &&
        /^http:\/\/(127\.0\.0\.1|localhost|10\.0\.2\.2)(:\d+)?$/.test(origin)
      ))
  )
    throw Error("Configure a secure API address for this build.");
  const res = await fetch(origin + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Origin: process.env.EXPO_PUBLIC_WEB_ORIGIN ?? origin,
      "Content-Type": "application/json",
      ...(session ? { Authorization: "Bearer " + session.token } : {}),
    },
    credentials: "omit",
    signal,
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    throw Error(serviceUnavailable);
  });
  const data = await res.json().catch(() => {
    throw Object.assign(
      Error(
        res.status === 401
          ? "Sign in again to continue."
          : res.status === 403
            ? "Access to this resource was denied."
            : serviceUnavailable,
      ),
      { status: res.status },
    );
  });
  if (!res.ok)
    throw Object.assign(Error(data.message ?? "Request failed."), {
      status: res.status,
      code: data.code,
    });
  return { data: data as T, token: res.headers.get("set-auth-token") };
}
