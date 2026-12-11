/** Exact decimal currency. Callers must round sub-cent amounts explicitly. */
export function toCents(value: string): bigint {
  const parts = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!parts)
    throw new RangeError(
      "Expected a decimal amount with at most two fractional digits.",
    );
  const [, sign, whole, fraction = ""] = parts;
  const absolute = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return sign === "-" ? -absolute : absolute;
}

export function fromCents(cents: bigint): string {
  const absolute = cents < 0n ? -cents : cents;
  return (
    (cents < 0n ? "-" : "") +
    String(absolute / 100n) +
    "." +
    String(absolute % 100n).padStart(2, "0")
  );
}
