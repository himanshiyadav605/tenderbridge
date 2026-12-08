import assert from "node:assert/strict";
import {
  generatePasswordResetToken,
  hashPasswordResetToken,
} from "../lib/password-reset.js";
import {
  validateForgotPasswordRequest,
  validatePasswordReset,
} from "../lib/user-input.js";

const validToken = "A".repeat(43);

assert.deepEqual(validateForgotPasswordRequest({ email: "  User@Example.com " }), {
  ok: true,
  email: "user@example.com",
});
assert.equal(validateForgotPasswordRequest({ email: "not-an-email" }).ok, false);
assert.equal(
  validatePasswordReset({
    token: validToken,
    password: "new-password",
    confirmPassword: "different",
  }).error,
  "Passwords do not match."
);
assert.equal(
  validatePasswordReset({
    token: validToken,
    password: "short",
    confirmPassword: "short",
  }).ok,
  false
);
assert.equal(
  validatePasswordReset({
    token: "invalid-token",
    password: "new-password",
    confirmPassword: "new-password",
  }).ok,
  false
);

const firstToken = generatePasswordResetToken();
const secondToken = generatePasswordResetToken();
assert.match(firstToken.token, /^[A-Za-z0-9_-]{43}$/);
assert.equal(firstToken.tokenHash, hashPasswordResetToken(firstToken.token));
assert.equal(firstToken.tokenHash.length, 64);
assert.notEqual(firstToken.token, firstToken.tokenHash);
assert.notEqual(firstToken.token, secondToken.token);

console.log("Password reset helper checks passed.");
