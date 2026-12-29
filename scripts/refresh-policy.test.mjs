import test from "node:test";
import assert from "node:assert/strict";
import { refreshInterval } from "../lib/refresh-policy.ts";

const idle = { visible: true, loaded: true, waiting: false, workerOnline: false, connected: true };

test("connected idle pages do not poll", () => assert.equal(refreshInterval(idle), 0));
test("persistent waiting uses broadcasts and only falls back when disconnected", () => {
  assert.equal(refreshInterval({ ...idle, waiting: true }), 0);
  assert.equal(refreshInterval({ ...idle, waiting: true, connected: false }), 30000);
});
test("online workers use a slower fallback", () => assert.equal(refreshInterval({ ...idle, workerOnline: true }), 30000));
test("disconnected pages retry", () => assert.equal(refreshInterval({ ...idle, connected: false }), 60000));
test("initial failures retry", () => assert.equal(refreshInterval({ ...idle, loaded: false }), 15000));
test("hidden idle pages and connected workers do not poll", () => {
  assert.equal(refreshInterval({ ...idle, visible: false, waiting: true, workerOnline: true }), 0);
  assert.equal(refreshInterval({ ...idle, visible: false, connected: false }), 0);
});
test("a disconnected background worker retries while on shift", () => {
  assert.equal(refreshInterval({ ...idle, visible: false, workerOnline: true, connected: false }), 20000);
});
