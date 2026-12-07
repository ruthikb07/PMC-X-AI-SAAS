import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";

export async function checkSafetyObservation(manager, engineer) {
  const title = "Loose gate at north access";
  const button = (s, name) => s.getByRole("button", { name, exact: true });
  const entry = (p) => p.getByRole("article", { name: title, exact: true });
  const choose = (s, label, option) =>
    s.getByLabel(label, { exact: true }).selectOption({ label: option });
  const image = Buffer.from(imageFixture("png", 139), "base64");
  await button(engineer, "Safety observations").click();
  await button(engineer, "Report a hazard").click();
  await engineer.getByLabel("Observed hazard").fill(title);
  await choose(engineer, "Observed severity", "high");
  await choose(engineer, "Observed location", "North pier");
  await choose(engineer, "Work package", "Substructure");
  await engineer
    .getByLabel("Observed at (local time)")
    .fill("2026-11-20T08:15");
  await engineer
    .getByLabel("Immediate action taken")
    .fill("Informed shift supervisor");
  await engineer.getByLabel("Photograph (optional)").setInputFiles({
    name: "access.png",
    mimeType: "image/png",
    buffer: image,
  });
  await button(engineer, "Submit observation").click();
  await entry(engineer).waitFor();
  await button(manager, "Safety observations").click();
  const link = await entry(manager)
    .getByRole("link", { name: "Original hazard photograph" })
    .getAttribute("href");
  const photo = await manager.request.get(new URL(link, manager.url()).href);
  assert.equal(photo.status(), 200);
  assert.deepEqual(await photo.body(), image);
  const projectPath = link.split("/safety-observations/")[0];
  const origin = new URL(manager.url()).origin;
  const issued = await manager.request.post(
    origin + projectPath + "/documents",
    {
      headers: { Origin: origin },
      data: {
        name: "Gate follow-up sheet",
        expectedRevision: 0,
        image: imageFixture("png", 140),
      },
    },
  );
  assert.equal(issued.status(), 201);
  await button(entry(manager), "Assign follow-up").click();
  await entry(manager)
    .getByLabel("Follow-up note")
    .fill("Record access gate follow-up");
  await choose(entry(manager), "Response owner", "Ravi Kumar");
  await entry(manager).getByLabel("Response due").fill("2026-11-22");
  await button(entry(manager), "Save follow-up").click();
  await entry(manager).getByText("Follow-up history (1)").waitFor();
  await button(engineer, "Refresh observations").click();
  await button(entry(engineer), "Record response").click();
  await entry(engineer)
    .getByLabel("Follow-up note")
    .fill("Documented the gate at handover");
  await choose(
    entry(engineer),
    "Issued response evidence",
    "Gate follow-up sheet · R1",
  );
  await button(entry(engineer), "Save follow-up").click();
  await entry(engineer).getByText("Follow-up history (2)").waitFor();
  await button(manager, "Refresh observations").click();
  await button(entry(manager), "Review follow-up").click();
  await entry(manager)
    .getByLabel("Follow-up note")
    .fill("Discussed the recorded response with the supervisor");
  await button(entry(manager), "Save follow-up").click();
  await entry(manager).getByText("Follow-up history (3)").waitFor();
  await manager.reload();
  await button(manager, "Safety observations").click();
  await entry(manager).getByText("Follow-up history (3)").click();
  await entry(manager)
    .getByText("Discussed the recorded response with the supervisor", {
      exact: true,
    })
    .waitFor();
  const evidence = await entry(manager)
    .getByRole("link", { name: "Gate follow-up sheet · R1" })
    .getAttribute("href");
  assert.equal(
    (await manager.request.get(new URL(evidence, manager.url()).href)).status(),
    200,
  );
  await entry(manager).screenshot({
    path: "docs/design/web-safety-observation.png",
  });
}
