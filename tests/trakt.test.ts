import assert from "node:assert/strict";
import test from "node:test";
import { classifyDeviceTokenStatus, isTokenExpired } from "../src/trakt/mappers.js";

test("classifyDeviceTokenStatus maps 200 to connected", () => {
  assert.equal(classifyDeviceTokenStatus(200), "connected");
});

test("classifyDeviceTokenStatus maps 400 and 429 to pending", () => {
  assert.equal(classifyDeviceTokenStatus(400), "pending");
  assert.equal(classifyDeviceTokenStatus(429), "pending");
});

test("classifyDeviceTokenStatus maps 404, 409, 410, and 418 to expired_or_denied", () => {
  assert.equal(classifyDeviceTokenStatus(404), "expired_or_denied");
  assert.equal(classifyDeviceTokenStatus(409), "expired_or_denied");
  assert.equal(classifyDeviceTokenStatus(410), "expired_or_denied");
  assert.equal(classifyDeviceTokenStatus(418), "expired_or_denied");
});

test("classifyDeviceTokenStatus maps any other status to unexpected", () => {
  assert.equal(classifyDeviceTokenStatus(500), "unexpected");
  assert.equal(classifyDeviceTokenStatus(503), "unexpected");
});

test("isTokenExpired is true when expiresAt is at or before now", () => {
  assert.equal(isTokenExpired(1000, 1000), true);
  assert.equal(isTokenExpired(1000, 1001), true);
});

test("isTokenExpired is false when expiresAt is after now", () => {
  assert.equal(isTokenExpired(1000, 999), false);
});
