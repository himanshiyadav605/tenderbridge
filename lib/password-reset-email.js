
import "server-only";

export function getPasswordResetEmailConfig() {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  const appUrl = process.env.APP_URL;

  if (!apiKey || !from || !appUrl) {
    throw new Error("Password reset email configuration is incomplete.");
  }

  let parsedAppUrl;
  try {
    parsedAppUrl = new URL(appUrl);
  } catch {
    throw new Error("APP_URL must be an absolute URL.");
  }

  if (
    (parsedAppUrl.protocol !== "http:" &&
      parsedAppUrl.protocol !== "https:") ||
    parsedAppUrl.username ||
    parsedAppUrl.password ||
    (process.env.NODE_ENV === "production" &&
      parsedAppUrl.protocol !== "https:")
  ) {
    throw new Error("APP_URL must be a valid HTTPS application URL in production.");
  }

  return { apiKey, from, appOrigin: parsedAppUrl.origin };
}

export function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export async function sendResendEmail(config, { email, subject, text, html }) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: config.from,
      to: [email],
      subject,
      text,
      html,
    }),
  });

  const result = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      `Resend HTTP ${response.status}: ${
        result?.message || JSON.stringify(result) || "Unknown provider error"
      }`
    );
  }

  if (!result?.id) {
    throw new Error("Resend returned no email ID.");
  }

  console.log("Resend accepted email:", result.id);

  return result;
}

export async function sendPasswordResetEmail(config, email, token) {
  const resetUrl = new URL("/reset-password", config.appOrigin);
  resetUrl.searchParams.set("token", token);
  const safeResetUrl = escapeHtml(resetUrl.toString());

  return sendResendEmail(config, {
    email,
    subject: "Reset your TenderBridge password",
    text: `Use this link to reset your TenderBridge password. It expires in 15 minutes: ${resetUrl}`,
    html: `<p>Use the link below to reset your TenderBridge password. It expires in 15 minutes.</p><p><a href="${safeResetUrl}">Reset your password</a></p><p>If you did not request this, you can ignore this email.</p>`,
  });
}
