import test from "node:test";
import assert from "node:assert/strict";
import {
  generateRefreshToken,
  hashPassword,
  hashRefreshToken,
  verifyPassword,
} from "./auth.crypto";

test("password hashing verifies the correct password", async () => {
  const password = "PeopleCore-Test-Password-123!";
  const hash = await hashPassword(password);

  assert.notEqual(hash, password);
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword("Wrong-Password", hash), false);
});

test("refresh tokens are cryptographically random", () => {
  const first = generateRefreshToken();
  const second = generateRefreshToken();

  assert.equal(first.length, 64);
  assert.notEqual(first, second);
});

test("refresh token hashes are deterministic and secret-dependent", () => {
  const token = generateRefreshToken();

  const first = hashRefreshToken(token, "first-test-secret");
  const second = hashRefreshToken(token, "first-test-secret");
  const third = hashRefreshToken(token, "different-test-secret");

  assert.equal(first, second);
  assert.notEqual(first, third);
  assert.notEqual(first, token);
});
