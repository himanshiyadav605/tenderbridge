import assert from "node:assert/strict";
import {
  isDisposableEmailDomain,
  isValidEmailSyntax,
} from "../lib/email-validation.js";
import {
  validateForgotPasswordRequest,
  validatePasswordReset,
  validateRegistration,
} from "../lib/user-input.js";

const maxLengthDomain = `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(61)}`;
const overLengthDomain = `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(62)}`;

for (const email of [
  "",
  "abc",
  "@example.com",
  "user@",
  "user@localhost",
  "user name@example.com",
  "user..name@example.com",
  "user@example..com",
  "user@-example.com",
  "user@example-.com",
  `${"a".repeat(65)}@example.com`,
  `${"a".repeat(64)}@${overLengthDomain}`,
]) {
  assert.equal(isValidEmailSyntax(email), false, email);
}

for (const email of [
  "person+tag@gmail.com",
  "  User.Name@Example.COM  ",
  "user@sub.example.co.uk",
  "user@bücher.de",
  `${"a".repeat(64)}@${maxLengthDomain}`,
]) {
  assert.equal(isValidEmailSyntax(email), true, email);
}

assert.equal(isDisposableEmailDomain("mailinator.com"), true);
assert.equal(isDisposableEmailDomain("sub.mailinator.com"), true);
assert.equal(isDisposableEmailDomain("gmail.com"), false);
assert.equal(isDisposableEmailDomain("outlook.com"), false);
assert.equal(
  validateRegistration({
    name: "Test User",
    email: "  User@Example.com ",
    password: "example-password",
    confirmPassword: "example-password",
  }).email,
  "user@example.com"
);
assert.equal(
  validateRegistration({
    name: "Test User",
    email: "invalid",
    password: "example-password",
    confirmPassword: "example-password",
  }).code,
  "EMAIL_INVALID_SYNTAX"
);
assert.deepEqual(validateForgotPasswordRequest({ email: "  User@Example.com " }), {
  ok: true,
  email: "user@example.com",
});
assert.equal(
  validatePasswordReset({
    token: "A".repeat(43),
    password: "new-password",
    confirmPassword: "different",
  }).error,
  "Passwords do not match."
);

console.log("Email validation helper checks passed.");
