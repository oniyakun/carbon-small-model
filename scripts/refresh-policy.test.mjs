import test from "node:test";
import assert from "node:assert/strict";
import { refreshInterval } from "../lib/refresh-policy.ts";

const idle = { visible: true, loaded: true, waiting: false, workerOnline: false, connected: true };

test("connected idle pages do not poll", () => assert.equal(refreshInterval(idle), 0));
test("waiting conversations use fallback polling", () => assert.equal(refreshInterval({ ...idle, waiting: true }), 8000));
test("online workers use a slower fallback", () => assert.equal(refreshInterval({ ...idle, workerOnline: true }), 30000));
test("disconnected pages retry", () => assert.equal(refreshInterval({ ...idle, connected: false }), 60000));
test("initial failures retry", () => assert.equal(refreshInterval({ ...idle, loaded: false }), 15000));
test("hidden pages never poll", () => assert.equal(refreshInterval({ ...idle, visible: false, waiting: true, workerOnline: true }), 0));
