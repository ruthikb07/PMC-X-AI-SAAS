// Use a separate, short-lived password session so deletion never changes the
// account already signed into the caller. The API enforces session freshness.
export async function deleteOwnAccount(options: {
  origin: string;
  nativeOrigin?: string;
  email: string;
  password: string;
  factor: string;
  expectedOwner?: string;
}) {
  const { origin, email, password, factor } = options;
  let token: string | null = null;
  async function post(path: string, body: object) {
    const response = await fetch(origin + path, {
      method: "POST",
      credentials: "omit",
      headers: {
        "Content-Type": "application/json",
        ...(options.nativeOrigin ? { Origin: options.nativeOrigin } : {}),
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data)
      throw Error(
        typeof data?.message === "string"
          ? data.message
          : "Request unsuccessful. Reconnect and try again.",
      );
    return { data, token: response.headers.get("set-auth-token") };
  }
  const login = await post("/api/auth/sign-in/email", { email, password });
  token = login.token;
  if (!token) throw Error("Fresh sign-in did not return a session.");
  try {
    if (options.expectedOwner && login.data.user?.id !== options.expectedOwner)
      throw Error("Sign in as the account shown on this device.");
    const status = await fetch(origin + "/v1/security/session", {
      headers: { Authorization: "Bearer " + token },
      credentials: "omit",
      cache: "no-store",
    });
    if (!status.ok) throw Error("Unable to verify the fresh sign-in.");
    if ((await status.json()).challengeRequired) {
      if (!factor.trim())
        throw Error("Enter your authenticator or backup code and retry.");
      await post("/v1/security/mfa/challenge", { code: factor.trim() });
    }
    const result = await post("/v1/security/account/anonymize", {
      confirmEmail: email,
      reason: "Account holder requested deletion",
    });
    if (result.data.anonymized !== true)
      throw Error("Deletion was not confirmed.");
    token = null;
  } finally {
    if (token) await post("/api/auth/sign-out", {}).catch(() => {});
  }
}
