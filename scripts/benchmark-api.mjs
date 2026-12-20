// Signal the benchmark only when this child owns the chosen listener.
// Use a file entry point so image workers inherit normal Node options.
if (
  !process.send ||
  process.env.HOST !== "127.0.0.1" ||
  !new URL(process.env.DATABASE_URL).pathname.startsWith("/bench13_")
)
  throw Error("Run through the local dashboard benchmark.");
await import("../apps/api/src/main.ts");
process.send("listening");
