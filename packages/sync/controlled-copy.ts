export async function verifiedCopyDigest(
  url: string,
  expected: string,
  hash: (bytes: ArrayBuffer) => Promise<ArrayBuffer>,
  token?: string,
) {
  const file = await fetch(url, {
    cache: "no-store",
    credentials: token ? "omit" : "same-origin",
    headers: token ? { Authorization: "Bearer " + token } : undefined,
  });
  if (!file.ok)
    throw Error("Active controlled copy unavailable. Refresh its status.");
  const bytes = new Uint8Array(await hash(await file.arrayBuffer()));
  const digest = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  if (digest !== expected)
    throw Error("Downloaded file does not match the issued revision.");
  return digest;
}
