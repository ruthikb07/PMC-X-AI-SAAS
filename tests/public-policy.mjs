import assert from "node:assert/strict";
import test from "node:test";
const base = process.env.WEB_TEST_ORIGIN ?? "http://127.0.0.1:3210";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname));
for (const route of ["/privacy", "/delete-account", "/"])
  test("public Construction OS links " + route, async () => {
    const response = await fetch(base + route, { redirect: "manual" });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /text\/html/);
    const html = (await response.text()).replace(
      /<script[\s\S]*?<\/script>/gi,
      "",
    );
    assert.match(html, /href="\/privacy"/);
    assert.match(html, /href="\/delete-account"/);
    if (route !== "/") {
      assert.match(html, /mailto:/);
      assert.match(html, /ownership/i);
      assert.match(html, /Construction OS/);
    }
    if (route === "/privacy") {
      assert.match(html, /<h1[^>]*>Construction OS Privacy Policy<\/h1>/);
      assert.doesNotMatch(html, /<form|<input|contenteditable/i);
      for (const word of [
        "audit",
        "photos",
        "documents",
        "on-device",
        "encryption",
        "retention",
        "Google Cloud",
        "deletion",
      ])
        assert.ok(html.toLowerCase().includes(word.toLowerCase()), word);
    }
  });
