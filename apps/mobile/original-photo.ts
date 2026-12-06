import { fromByteArray } from "base64-js";
import { origin, type Session } from "./api";
export async function originalPhoto(path: string, session: Session) {
  const res = await fetch(origin + path, {
    headers: { Authorization: "Bearer " + session.token },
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
