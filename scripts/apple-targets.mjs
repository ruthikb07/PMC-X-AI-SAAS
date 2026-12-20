// Select both target families before creating any disposable simulators.
export function chooseRuntime(runtimes, fallback = []) {
  const candidates = runtimes
    .filter((r) => r.isAvailable && r.identifier.includes("SimRuntime.iOS-"))
    .sort((a, b) =>
      b.version.localeCompare(a.version, undefined, { numeric: true }),
    );
  for (const runtime of candidates) {
    const supported = runtime.supportedDeviceTypes ?? fallback;
    const devices = ["iPhone", "iPad"].map((family) =>
      supported.find((d) => d.identifier && d.name?.startsWith(family)),
    );
    if (devices.every(Boolean)) return { runtime, devices };
  }
  throw Error(
    "Install an available iOS simulator runtime with iPhone and iPad device types in Xcode.",
  );
}

export async function verifyFamilies(devices, verify, record) {
  const failures = [];
  for (const device of devices) {
    const family = device.name.startsWith("iPhone") ? "iPhone" : "iPad";
    let status = "failed";
    try {
      await verify(device, family);
      status = "passed";
    } catch (error) {
      failures.push({ family, error });
    }
    record({ family, model: device.name, status });
  }
  if (failures.length)
    throw new AggregateError(
      failures.map((f) => f.error),
      "Simulator verification failed for " +
        failures.map((f) => f.family).join(", "),
    );
}
