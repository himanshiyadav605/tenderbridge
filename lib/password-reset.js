import { createHash, randomBytes } from "crypto";

export const SINGLE_USE_TOKEN_TTL_MS = 15 * 60 * 1000;
export const PASSWORD_RESET_TOKEN_TTL_MS = SINGLE_USE_TOKEN_TTL_MS;

export function hashToken(token) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export const hashPasswordResetToken = hashToken;

export function generateToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashToken(token) };
}

export const generatePasswordResetToken = generateToken;
