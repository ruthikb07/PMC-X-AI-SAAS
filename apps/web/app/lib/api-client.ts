import {
  fetchWithUploadRetry,
  DocumentUpload,
} from "../../../../packages/contracts/upload-retry";
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
  get requiresMfa() {
    return this.status === 401 && this.code === "MFA_REQUIRED";
  }
}

export async function request<T>(
  url: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  let response: Response;
  let text: string;
  try {
    response = await fetchWithUploadRetry(
      url,
      {
        method: body === undefined ? "GET" : "POST",
        credentials: "include",
        cache: "no-store",
        signal,
        headers:
          body === undefined
            ? undefined
            : {
                "Content-Type": DocumentUpload.is(body)
                  ? body.body.type
                  : "application/json",
              },
        body: DocumentUpload.is(body)
          ? body.body
          : body === undefined
            ? undefined
            : JSON.stringify(body),
      },
      body,
    );
    text = await response.text();
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      error instanceof Error ? error.message : "Request failed.",
    );
  }
  let data;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    if (response.ok)
      throw new ApiError(
        response.status,
        "INVALID_RESPONSE",
        "Expected a JSON response.",
      );
    data = text;
  }
  if (!response.ok) {
    const message = typeof data === "string" ? data.trim() : data?.message;
    throw new ApiError(
      response.status,
      typeof data?.code === "string" ? data.code : "HTTP_" + response.status,
      typeof message === "string" && message && !message.startsWith("<")
        ? message
        : Array.isArray(message)
          ? message.join(", ")
          : response.statusText || "Request failed.",
    );
  }
  return data;
}
