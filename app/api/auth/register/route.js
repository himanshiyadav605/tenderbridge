import connectDB from "../../../../lib/db";
import { hashPassword } from "../../../../lib/password";
import { validateEmailDomain } from "../../../../lib/email-validation";
import { allowRegistrationRequest } from "../../../../lib/password-reset-rate-limit";
import { isDuplicateKeyError, jsonResult, readJsonBody } from "../../../../lib/http";
import { validateRegistration } from "../../../../lib/user-input";
import User from "../../../../models/User";

const DUPLICATE_EMAIL_ERROR = "An account with this email already exists.";
const TEMPORARY_ERROR = "Registration is temporarily unavailable. Please try again later.";

function logRegistrationError(stage, error) {
  const details = {
    stage,
    name: error instanceof Error ? error.name : "UnknownError",
    message: error instanceof Error ? error.message : "Unknown registration error.",
  };

  if (process.env.NODE_ENV !== "production" && error instanceof Error) {
    details.stack = error.stack;
  }

  console.error("Registration failed.", details);
}

export async function POST(request) {
  const parsed = await readJsonBody(request);
  if (!parsed.ok) {
    return jsonResult({ error: parsed.error }, 400);
  }

  const validation = validateRegistration(parsed.body);
  if (!validation.ok) {
    return jsonResult(
      { code: validation.code, error: validation.error },
      validation.status
    );
  }

  let stage = "MongoDB connection";
  try {
    await connectDB();

    stage = "registration rate limiting";
    if (!(await allowRegistrationRequest(request, validation.email))) {
      return jsonResult(
        { error: "Too many registration attempts. Please try again later." },
        429
      );
    }

    stage = "email domain validation";
    const emailDomain = await validateEmailDomain(validation.email);
    if (!emailDomain.ok) {
      return jsonResult(
        { code: emailDomain.code, error: emailDomain.error },
        400
      );
    }
    if (emailDomain.dnsUnavailable) {
      console.warn("Email domain DNS lookup was temporarily unavailable.");
    }

    stage = "duplicate account check";
    if (await User.exists({ email: validation.email })) {
      return jsonResult(
        { code: "EMAIL_ALREADY_EXISTS", error: DUPLICATE_EMAIL_ERROR },
        409
      );
    }

    stage = "password hashing";
    const passwordHash = await hashPassword(validation.password);
    stage = "user creation";
    await User.create({
      name: validation.name,
      email: validation.email,
      passwordHash,
      role: "msme",
    });

    return jsonResult(
      { ok: true, message: "Account created successfully. You can now sign in." },
      201
    );
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return jsonResult(
        { code: "EMAIL_ALREADY_EXISTS", error: DUPLICATE_EMAIL_ERROR },
        409
      );
    }
    logRegistrationError(stage, error);
    return jsonResult(
      { error: TEMPORARY_ERROR },
      503
    );
  }
}
