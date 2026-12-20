import assert from "node:assert/strict";

export async function checkPhase10Browser(page) {
  await page
    .getByRole("button", { name: "Control tower", exact: true })
    .click();
  await page
    .getByRole("region", {
      name: "Multi-project executive control tower",
      exact: true,
    })
    .waitFor();
  await page
    .getByRole("table", { name: "Control tower currency totals", exact: true })
    .waitFor();

  // Keyboard-focusable filters & currency filter application
  const curSelect = page.getByLabel("Filter by currency", { exact: true });
  await curSelect.focus();
  const report = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname.endsWith("/control-tower") &&
      url.searchParams.get("currency") === "INR" &&
      response.status() === 200
    );
  });
  await curSelect.selectOption("INR");
  assert.equal((await (await report).json()).filters.currency, "INR");
  await page
    .getByRole("note")
    .filter({ hasText: /· INR ·/ })
    .waitFor();

  // KPI Formula Dictionary expansion
  await page
    .getByText("KPI Formula Dictionary & Governance Rules", { exact: true })
    .click();
  await page
    .getByText("Financial Forecast Estimate at Completion (EAC)", {
      exact: true,
    })
    .waitFor();

  // Reconciled Excel & PDF exports trigger valid authenticated downloads
  const [xlsxDl] = await Promise.all([
    page.waitForEvent("download"),
    page
      .getByRole("button", {
        name: "Export Control Tower Excel (.xlsx)",
        exact: true,
      })
      .click(),
  ]);
  assert.equal(xlsxDl.suggestedFilename(), "control-tower-report.xlsx");

  const [pdfDl] = await Promise.all([
    page.waitForEvent("download"),
    page
      .getByRole("button", {
        name: "Export Control Tower PDF (.pdf)",
        exact: true,
      })
      .click(),
  ]);
  assert.equal(pdfDl.suggestedFilename(), "control-tower-report.pdf");

  // 390px narrow viewport zero horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
  assert.equal(overflow, false);
  await page.setViewportSize({ width: 1280, height: 800 });
}
