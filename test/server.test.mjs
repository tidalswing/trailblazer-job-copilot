import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { openStore } from "../src/queue.mjs";
import { createServer } from "../src/server.mjs";

let server; let base; let store;
const TOKEN = "test-token-not-secret";

before(async () => {
  store = openStore(mkdtempSync(path.join(os.tmpdir(), "tjc-")));
  store.saveJobs([{ id: "greenhouse:1", title: "Architect", company: "Acme", status: "queued", score: 70 }]);
  ({ server } = createServer({ cfg: {}, store, profile: {} }, { token: TOKEN, fetchImpl: async () => ({ ok: false }) }));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const post = (action, headers = {}, body = {}) => fetch(`${base}/api/${action}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

test("binds to the loopback address", () => {
  assert.equal(server.address().address, "127.0.0.1");
});

test("POST without the token is refused", async () => {
  assert.equal((await post("pause", {}, { on: true })).status, 403);
  assert.equal((await post("pause", { "x-token": "wrong" }, { on: true })).status, 403);
  assert.equal(store.pauseState().paused, false);
});

test("POST from a foreign Origin is refused, even with the token", async () => {
  const r = await post("applied", { "x-token": TOKEN, origin: "https://evil.example" }, { id: "greenhouse:1" });
  assert.equal(r.status, 403);
  assert.equal(store.jobs()[0].status, "queued");
});

test("token + own Origin works", async () => {
  const r = await post("applied", { "x-token": TOKEN, origin: base }, { id: "greenhouse:1" });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
  assert.equal(store.jobs()[0].status, "applied");
  assert.ok(store.jobs()[0].applied);
});

test("the page embeds the token and unknown actions 404", async () => {
  assert.ok((await (await fetch(`${base}/`)).text()).includes(TOKEN));
  assert.equal((await post("submit", { "x-token": TOKEN })).status, 404, "there is no submit action");
});
