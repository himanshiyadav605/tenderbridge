import { createHash } from "crypto";
import { isDuplicateKeyError } from "./http";
import PasswordResetRateLimit from "../models/PasswordResetRateLimit";

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

function requestIp(request) {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) {
    return realIp;
  }

  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const forwardedIp = forwardedFor.split(",").pop()?.trim();
    if (forwardedIp) {
      return forwardedIp;
    }
  }

  return "unknown";
}

async function incrementBucket(scope, identity, limit, windowMs, now) {
  const windowNumber = Math.floor(now / windowMs);
  const identityHash = createHash("sha256").update(identity, "utf8").digest("hex");
  const bucketKey = `${scope}:${windowNumber}:${identityHash}`;
  const expiresAt = new Date((windowNumber + 2) * windowMs);

  let bucket;
  try {
    bucket = await PasswordResetRateLimit.findOneAndUpdate(
      { bucketKey },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
      { new: true, upsert: true }
    );
  } catch (error) {
    if (!isDuplicateKeyError(error)) {
      throw error;
    }

    bucket = await PasswordResetRateLimit.findOneAndUpdate(
      { bucketKey },
      { $inc: { count: 1 } },
      { new: true }
    );
    if (!bucket) {
      throw error;
    }
  }

  return bucket.count <= limit;
}

export async function allowPasswordResetRequest(request, email) {
  const now = Date.now();
  const [ipAllowed, emailAllowed] = await Promise.all([
    incrementBucket("request-ip-15m", requestIp(request), 5, FIFTEEN_MINUTES, now),
    incrementBucket("request-email-1h", email, 3, ONE_HOUR, now),
  ]);
  return ipAllowed && emailAllowed;
}

export async function allowPasswordResetAttempt(request) {
  return incrementBucket(
    "reset-ip-15m",
    requestIp(request),
    10,
    FIFTEEN_MINUTES,
    Date.now()
  );
}

export async function allowRegistrationRequest(request, email) {
  const now = Date.now();
  const [ipAllowed, emailAllowed] = await Promise.all([
    incrementBucket(
      "registration-ip-15m",
      requestIp(request),
      5,
      FIFTEEN_MINUTES,
      now
    ),
    incrementBucket(
      "registration-email-1h",
      email,
      3,
      ONE_HOUR,
      now
    ),
  ]);
  return ipAllowed && emailAllowed;
}
