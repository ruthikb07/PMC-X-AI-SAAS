import { fromByteArray } from "base64-js";
import { origin, type Session } from "./api";
export async function originalPhoto(path: string, session: Session) {
  return privateImage(origin + path, session.token);
}
export async function privateImage(
  url: string,
  token: string,
  signal?: AbortSignal,
) {
  const res = await fetch(url, {
    signal,
    headers: { Authorization: "Bearer " + token },
    credentials: "omit",
    cache: "no-store",
  });
  if (!res.ok)
    throw Object.assign(Error("Photograph unavailable."), {
      status: res.status,
    });
  const mime = res.headers.get("Content-Type")?.split(";")[0];
  if (mime !== "image/png" && mime !== "image/jpeg")
    throw Error("Unsupported photograph.");
  return (
    "data:" +
    mime +
    ";base64," +
    fromByteArray(new Uint8Array(await res.arrayBuffer()))
  );
}
