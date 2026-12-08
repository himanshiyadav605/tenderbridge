
import connectDB from "../../../../lib/db";
import { jsonResult, readJsonBody } from "../../../../lib/http";
import {
  allowPasswordResetRequest,
} from "../../../../lib/password-reset-rate-limit";
import {
  generatePasswordResetToken,
  PASSWORD_RESET_TOKEN_TTL_MS,
} from "../../../../lib/password-reset";
import {
  getPasswordResetEmailConfig,
  sendPasswordResetEmail,
} from "../../../../lib/password-reset-email";
import { validateForgotPasswordRequest } from "../../../../lib/user-input";
import User from "../../../../models/User";

const GENERIC_RESPONSE =
  "If an account exists with this email, password reset instructions will be sent shortly.";
const TEMPORARY_ERROR = "Password reset is temporarily unavailable. Please try again later.";

export async function POST(request) {
  const parsed = await readJsonBody(request);
  if (!parsed.ok) {
    return jsonResult({ error: parsed.error }, 400);
  }

  const validation = validateForgotPasswordRequest(parsed.body);
  if (!validation.ok) {
    return jsonResult({ error: validation.error }, validation.status);
  }

  let emailConfig;
  try {
    emailConfig = getPasswordResetEmailConfig();
  } catch {
    console.error("Password reset email configuration is missing or invalid.");
    return jsonResult({ error: TEMPORARY_ERROR }, 503);
  }

  try {
    const dbConnection = await connectDB();

    console.log("Connected MongoDB database:", dbConnection.connection.name);
    console.log("Connected MongoDB host:", dbConnection.connection.host);
    console.log("User collection:", User.collection.collectionName);

    if (!(await allowPasswordResetRequest(request, validation.email))) {
      return jsonResult(
        { error: "Too many reset requests. Please try again later." },
        429
      );
    }

    const user = await User.findOne({ email: validation.email }).select("_id email");

    console.log("Password reset account found:", Boolean(user));

    if (user) {
      const { token, tokenHash } = generatePasswordResetToken();

      const update = await User.updateOne(
        { _id: user._id },
        {
          $set: {
            passwordResetTokenHash: tokenHash,
            passwordResetTokenExpiresAt: new Date(Date.now() + PASSWORD_RESET_TOKEN_TTL_MS),
          },
        }
      );

      console.log("Password reset token saved:", update.matchedCount > 0);

      if (update.matchedCount > 0) {
        try {
          await sendPasswordResetEmail(emailConfig, user.email, token);
          console.log("Password reset email function completed.");
        } catch (error) {
          console.error(
            "Password reset email delivery failed.",
            error instanceof Error ? error.message : "Unknown email delivery error."
          );
        }
      }
    }

    return jsonResult({ ok: true, message: GENERIC_RESPONSE });
  } catch (error) {
    console.error(
      "Password reset request failed.",
      error instanceof Error ? error.name : "Unknown error."
    );
    return jsonResult({ error: TEMPORARY_ERROR }, 503);
  }
}
