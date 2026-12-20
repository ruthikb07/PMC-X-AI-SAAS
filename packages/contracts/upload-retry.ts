// v1 envelope: one UTF-8 JSON line, LF, then the unchanged file bytes.
// Blob parts are immutable so a retry cannot pick up changes from the form.
// A client and its form can load separate copies of the contracts module.
const documentBrand = Symbol.for("construction-os.document-upload.v1");
export class DocumentUpload {
  readonly [documentBrand] = true;
  static is(value: unknown): value is DocumentUpload {
    return (value as DocumentUpload | null)?.[documentBrand] === true;
  }
  readonly body: Blob;
  readonly name: string;
  readonly expectedRevision: number;
  readonly kind: "pdf" | "image";
  readonly file: Blob;
  readonly audience: "project" | "procurement";
  constructor(
    name: string,
    expectedRevision: number,
    kind: "pdf" | "image",
    file: Blob,
    audience: "project" | "procurement" = "project",
  ) {
    this.name = name;
    this.expectedRevision = expectedRevision;
    this.kind = kind;
    this.file = file;
    this.audience = audience;
    if (!file.size || file.size > 4_500_000)
      throw Error("Choose a PDF, JPEG or PNG up to 4.5 MB.");
    const line = JSON.stringify({
      v: 1,
      name,
      expectedRevision,
      kind,
      audience,
    });
    this.body = new Blob([line, "\n", file], {
      type: "application/octet-stream",
    });
    Object.freeze(this);
  }
}

// Only these two endpoints can reconcile an ambiguous write using the
// original request. Inspect the actual bytes to be replayed, not a mutable
// draft. Parse only on failure so successful photo uploads need no extra copy.
function socketClosed(error: unknown) {
  const failure = error as { code?: string; cause?: { code?: string } } | null;
  return ["ECONNRESET", "EPIPE", "UND_ERR_SOCKET"].includes(
    failure?.cause?.code ?? failure?.code ?? "",
  );
}

function recoverable(url: string, init: RequestInit) {
  if (init.method !== "POST" || typeof init.body !== "string") return null;
  const route =
    /^(?:https?:\/\/[^/?#]+)?\/v1\/projects\/[\w-]+\/(documents|reports)$/.exec(
      url,
    )?.[1];
  if (!route) return null;
  try {
    const data = JSON.parse(init.body);
    if (
      route === "documents" &&
      typeof data.name === "string" &&
      data.name.trim() &&
      Number.isSafeInteger(data.expectedRevision) &&
      data.expectedRevision >= 0 &&
      (typeof data.image === "string") !== (typeof data.pdf === "string")
    ) {
      return { route, data };
    }
    if (
      route === "reports" &&
      typeof data.photo === "string" &&
      typeof data.operation === "string" &&
      /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(data.operation)
    )
      return { route, data };
  } catch {
    return null;
  }
  return null;
}

// A metadata round trip is worthwhile for a large file. Older runtimes
// without Web Crypto retain the existing same-revision recovery path.
async function receiptBody(data: Record<string, unknown> | DocumentUpload) {
  if (DocumentUpload.is(data)) {
    if (!globalThis.crypto?.subtle) return null;
    const { name, expectedRevision, audience, kind, file } = data;
    return proof(
      { name, expectedRevision, audience, kind },
      await file.arrayBuffer(),
    );
  }
  const encoded = (data.image ?? data.pdf) as string;
  if (encoded.length < 65536 || !globalThis.crypto?.subtle) return null;
  try {
    const decoder = Uint8Array as typeof Uint8Array & {
      fromBase64?: (text: string) => Uint8Array<ArrayBuffer>;
    };
    const bytes = decoder.fromBase64
      ? decoder.fromBase64(encoded)
      : Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0));
    return await proof(
      {
        name: data.name,
        expectedRevision: data.expectedRevision,
        audience: data.audience ?? "project",
        kind: data.image === undefined ? "pdf" : "image",
      },
      bytes.buffer,
    );
  } catch {
    return null;
  }
}

async function proof(fields: Record<string, unknown>, bytes: ArrayBuffer) {
  const sha = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  const digest = Array.from(new Uint8Array(sha), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
  return JSON.stringify({ ...fields, digest });
}

export async function fetchWithUploadRetry(
  url: string,
  init: RequestInit,
  payload: unknown,
  send: typeof fetch = fetch,
): Promise<Response> {
  const body = payload as Record<string, unknown> | null;
  const binary =
    DocumentUpload.is(payload) &&
    init.body === payload.body &&
    init.method === "POST" &&
    /^(?:https?:\/\/[^/?#]+)?\/v1\/projects\/[\w-]+\/documents$/.test(url)
      ? payload
      : null;
  const upload =
    binary !== null ||
    (!!body &&
      typeof body.pdf === "string" &&
      Number.isSafeInteger(body.expectedRevision) &&
      /\/v1\/projects\/[\w-]+\/documents$/.test(url) &&
      init.method === "POST") ||
    (!!body &&
      /\/v1\/projects\//.test(url) &&
      (typeof body.photo === "string" || typeof body.image === "string") &&
      ((typeof body.operation === "string" && body.operation.length > 0) ||
        (url.endsWith("/documents") &&
          Number.isInteger(body.expectedRevision))));
  const request = { ...init };
  let replayed = false;
  let attempt = 0;
  for (;;) {
    if (request.signal?.aborted)
      throw request.signal.reason ?? Error("Upload cancelled.");
    let response: Response;
    try {
      response = await send(url, request);
    } catch (error) {
      if (
        replayed ||
        request.signal?.aborted ||
        (error as { name?: string } | null)?.name === "AbortError"
      )
        throw error;
      const reset = socketClosed(error);
      if (!reset && !(error instanceof TypeError)) throw error;
      const recovery = binary
        ? { route: "documents", data: binary }
        : recoverable(url, request);
      if (!recovery) throw error;
      if (recovery.route === "documents") {
        const proof = await receiptBody(recovery.data);
        if (request.signal?.aborted) throw error;
        if (proof) {
          // Browsers often hide socket codes. For an opaque failure only
          // read a receipt. Never repeat the write without a known reset.
          const headers = new Headers(request.headers);
          headers.set("Content-Type", "application/json");
          const result = await send(url + "/receipt", {
            ...request,
            headers,
            body: proof,
          });
          if (result.status !== 404) return result;
        }
      }
      if (!reset) throw error;
      replayed = true;
      continue;
    }
    if (
      !upload ||
      response.status !== 503 ||
      attempt >= 3 ||
      init.signal?.aborted
    )
      return response;
    let data;
    try {
      data = await response.clone().json();
    } catch {
      return response;
    }
    if (data?.message !== "Upload processing is busy. Retry shortly.")
      return response;
    const signal = init.signal;
    await new Promise<void>((resolve, reject) => {
      const cancel = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", cancel);
        reject(signal?.reason ?? Error("Upload cancelled."));
      };
      const timer = setTimeout(
        () => {
          signal?.removeEventListener("abort", cancel);
          resolve();
        },
        300 * 2 ** attempt++ + Math.floor(Math.random() * 250),
      );
      if (signal?.aborted) cancel();
      else signal?.addEventListener("abort", cancel, { once: true });
    });
  }
}
