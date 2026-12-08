import assert from "node:assert/strict";
import mongoose from "mongoose";
import connectDB from "../lib/db.js";
import { hashPassword } from "../lib/password.js";
import {
  generatePasswordResetToken,
  PASSWORD_RESET_TOKEN_TTL_MS,
} from "../lib/password-reset.js";
import User from "../models/User.js";
import {
  createIntegrationRunId,
  startIntegrationTestServer,
} from "./integration-test-setup.mjs";

async function postJson(baseUrl, path, body, ip) {
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-real-ip": ip },
    body: JSON.stringify(body),
  });
}

async function run() {
  const runId = createIntegrationRunId();
  const email = `tenderbridge-${runId}@gmail.com`;
  const password = `Registration-${runId}!`;
  const emailsToClean = [];
  emailsToClean.push(email);
  let server;

  try {
    server = await startIntegrationTestServer({ production: true });
    await connectDB();
    const api = (path, body) => postJson(server.baseUrl, path, body, runId);

    const invalidSyntax = await api("/api/auth/register", {
      name: "Email Validation Test",
      email: "abc",
      password,
      confirmPassword: password,
    });
    assert.equal(invalidSyntax.status, 400);
    assert.equal((await invalidSyntax.json()).code, "EMAIL_INVALID_SYNTAX");

    const invalidDomainEmail = `test-${runId}@missing-${runId}.invalid`;
    emailsToClean.push(invalidDomainEmail);
    const invalidDomain = await api("/api/auth/register", {
      name: "Email Validation Test",
      email: invalidDomainEmail,
      password,
      confirmPassword: password,
    });
    const invalidDomainBody = await invalidDomain.json();
    assert.equal(invalidDomain.status, 400, JSON.stringify(invalidDomainBody));

    const disposableEmail = `test-${runId}@mailinator.com`;
    emailsToClean.push(disposableEmail);
    const disposable = await api("/api/auth/register", {
      name: "Email Validation Test",
      email: disposableEmail,
      password,
      confirmPassword: password,
    });
    assert.equal(disposable.status, 400);
    assert.equal((await disposable.json()).code, "EMAIL_DISPOSABLE");

    const registration = await api("/api/auth/register", {
      name: "Email Validation Test",
      email,
      password,
      confirmPassword: password,
    });
    assert.equal(registration.status, 201);

    const user = await User.findOne({ email });
    assert.ok(user);
    assert.equal(user.isEmailVerified, true);

    const storedUser = await User.collection.findOne({ _id: user._id });
    assert.equal(storedUser.emailVerificationTokenHash, undefined);
    assert.equal(storedUser.emailVerificationTokenExpiresAt, undefined);

    const duplicate = await api("/api/auth/register", {
      name: "Email Validation Test",
      email,
      password,
      confirmPassword: password,
    });
    assert.equal(duplicate.status, 409);
    assert.equal((await duplicate.json()).code, "EMAIL_ALREADY_EXISTS");

    const login = await api("/api/auth/login", {
      email,
      password,
    });
    assert.equal(login.status, 200);
    assert.match(login.headers.get("set-cookie") || "", /tb_session=[^;]+/);

    const legacyEmail = `legacy-${runId}@gmail.com`;
    emailsToClean.push(legacyEmail);
    const legacyUser = await User.create({
      name: "Legacy Account",
      email: legacyEmail,
      passwordHash: await hashPassword(password),
      role: "msme",
      isEmailVerified: false,
    });

    const legacyLogin = await api("/api/auth/login", {
      email: legacyEmail,
      password,
    });
    assert.equal(legacyLogin.status, 200);

    const resetEmail = `reset-${runId}@gmail.com`;
    emailsToClean.push(resetEmail);
    const resetPassword = `Reset-${runId}!`;
    const { token, tokenHash } = generatePasswordResetToken();
    const resetUser = await User.create({
      name: "Password Reset Test",
      email: resetEmail,
      passwordHash: await hashPassword(password),
      passwordResetTokenHash: tokenHash,
      passwordResetTokenExpiresAt: new Date(
        Date.now() + PASSWORD_RESET_TOKEN_TTL_MS
      ),
      role: "msme",
    });

    const resetResponse = await api(
      "/api/auth/reset-password",
      {
        token,
        password: resetPassword,
        confirmPassword: resetPassword,
      }
    );
    assert.equal(resetResponse.status, 200);

    const resetStoredUser = await User.findById(resetUser._id)
      .select("+passwordResetTokenHash +passwordResetTokenExpiresAt +passwordResetLastUsedTokenHash")
      .lean();
    assert.equal(resetStoredUser.passwordResetTokenHash, undefined);
    assert.equal(resetStoredUser.passwordResetTokenExpiresAt, undefined);
    assert.equal(resetStoredUser.passwordResetLastUsedTokenHash, tokenHash);

    const resetTokenReuse = await api(
      "/api/auth/reset-password",
      {
        token,
        password: `Reused-${runId}!`,
        confirmPassword: `Reused-${runId}!`,
      }
    );
    assert.equal(resetTokenReuse.status, 410);

    const oldPasswordLogin = await api("/api/auth/login", {
      email: resetEmail,
      password,
    });
    assert.equal(oldPasswordLogin.status, 401);

    const newPasswordLogin = await api("/api/auth/login", {
      email: resetEmail,
      password: resetPassword,
    });
    assert.equal(newPasswordLogin.status, 200);

    console.log("Registration, login, and password reset integration checks passed.");
  } finally {
    if (emailsToClean.length > 0) {
      await User.deleteMany({ email: { $in: emailsToClean } });
    }
    if (server) {
      await server.stop();
    }
    await mongoose.disconnect();
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
