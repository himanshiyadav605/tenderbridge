import connectDB from "../../../../lib/db";
import { jsonResult, readJsonBody } from "../../../../lib/http";
import { hashPassword } from "../../../../lib/password";
import {
  allowPasswordResetAttempt,
} from "../../../../lib/password-reset-rate-limit";
import { hashPasswordResetToken } from "../../../../lib/password-reset";
import { validatePasswordReset } from "../../../../lib/user-input";
import User from "../../../../models/User";

async function getTokenState(tokenHash, now) {
  const user = await User.findOne({ passwordResetTokenHash: tokenHash })
    .select("_id +passwordResetTokenExpiresAt")
    .lean();

  if (user) {
    if (
      !(user.passwordResetTokenExpiresAt instanceof Date) ||
      user.passwordResetTokenExpiresAt <= now
    ) {
      return { state: "expired" };
    }
    return { state: "valid", user };
  }

  if (await User.exists({ passwordResetLastUsedTokenHash: tokenHash })) {
    return { state: "used" };
  }
  return { state: "invalid" };
}

function tokenError(state) {
  if (state === "expired") {
    return jsonResult(
      { error: "This password reset link has expired. Request a new one." },
      410
    );
  }
  if (state === "used") {
    return jsonResult(
      { error: "This password reset link has already been used." },
      410
    );
  }
  return jsonResult(
    { error: "This password reset link is invalid. Request a new one." },
    400
  );
}

export async function POST(request) {
  const parsed = await readJsonBody(request);
  if (!parsed.ok) {
    return jsonResult({ error: parsed.error }, 400);
  }

  const validation = validatePasswordReset(parsed.body);
  if (!validation.ok) {
    return jsonResult({ error: validation.error }, validation.status);
  }

  try {
    await connectDB();

    if (!(await allowPasswordResetAttempt(request))) {
      return jsonResult(
        { error: "Too many attempts. Please try again later." },
        429
      );
    }

    const tokenHash = hashPasswordResetToken(validation.token);
    const now = new Date();
    const token = await getTokenState(tokenHash, now);
    if (token.state !== "valid") {
      return tokenError(token.state);
    }

    const passwordHash = await hashPassword(validation.password);
    const consumed = await User.findOneAndUpdate(
      {
        _id: token.user._id,
        passwordResetTokenHash: tokenHash,
        passwordResetTokenExpiresAt: { $gt: new Date() },
      },
      {
        $set: {
          passwordHash,
          passwordResetLastUsedTokenHash: tokenHash,
        },
        $unset: {
          passwordResetTokenHash: 1,
          passwordResetTokenExpiresAt: 1,
        },
      },
      { new: false }
    ).select("_id");

    if (!consumed) {
      const latestTokenState = await getTokenState(tokenHash, new Date());
      return tokenError(latestTokenState.state);
    }

    return jsonResult({ ok: true });
  } catch (error) {
    console.error(
      "Password reset failed.",
      error instanceof Error ? error.name : "Unknown error."
    );
    return jsonResult(
      { error: "Password reset is temporarily unavailable. Please try again later." },
      503
    );
  }
}
