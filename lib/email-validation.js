import { resolve4, resolve6, resolveMx } from "node:dns/promises";
import { domainToASCII } from "node:url";

const EMAIL_MAX_LENGTH = 254;
const LOCAL_PART_PATTERN =
  /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const DOMAIN_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const DNS_TIMEOUT_MS = 3000;
const DISPOSABLE_DOMAINS = new Set([
  "10minutemail.com",
  "dispostable.com",
  "fakeinbox.com",
  "getnada.com",
  "guerrillamail.com",
  "maildrop.cc",
  "mailinator.com",
  "mohmal.com",
  "sharklasers.com",
  "tempmail.com",
  "temp-mail.org",
  "throwawaymail.com",
  "trashmail.com",
  "yopmail.com",
]);
const NO_RECORD_CODES = new Set(["ENODATA", "ENOTFOUND"]);

function asciiDomain(domain) {
  const ascii = domainToASCII(domain).toLowerCase();
  if (!ascii || ascii.length > 253 || ascii.endsWith(".")) {
    return "";
  }

  const labels = ascii.split(".");
  if (
    labels.length < 2 ||
    labels.some((label) => !DOMAIN_LABEL_PATTERN.test(label)) ||
    !/[a-z]/.test(labels[labels.length - 1])
  ) {
    return "";
  }

  return ascii;
}

export function isValidEmailSyntax(value) {
  if (typeof value !== "string") {
    return false;
  }

  const email = value.trim();
  const atIndex = email.indexOf("@");
  if (!email || atIndex <= 0 || atIndex !== email.lastIndexOf("@")) {
    return false;
  }

  const localPart = email.slice(0, atIndex);
  const domain = asciiDomain(email.slice(atIndex + 1));
  if (
    localPart.length > 64 ||
    !LOCAL_PART_PATTERN.test(localPart) ||
    !domain
  ) {
    return false;
  }

  return Buffer.byteLength(`${localPart}@${domain}`, "utf8") <= EMAIL_MAX_LENGTH;
}

export function isDisposableEmailDomain(domain) {
  const normalizedDomain = domainToASCII(domain).toLowerCase();
  return [...DISPOSABLE_DOMAINS].some(
    (blockedDomain) =>
      normalizedDomain === blockedDomain ||
      normalizedDomain.endsWith(`.${blockedDomain}`)
  );
}

function withDnsTimeout(lookup) {
  let timeout;
  return Promise.race([
    lookup(),
    new Promise((resolve, reject) => {
      timeout = setTimeout(() => {
        const error = new Error("DNS lookup timed out.");
        error.code = "ETIMEOUT";
        reject(error);
      }, DNS_TIMEOUT_MS);
    }),
  ]).finally(() => clearTimeout(timeout));
}

function isValidMxRecord(record) {
  if (
    !record ||
    !Number.isFinite(record.priority) ||
    typeof record.exchange !== "string" ||
    record.exchange === "."
  ) {
    return false;
  }

  const exchange = record.exchange.replace(/\.$/, "");
  const ascii = domainToASCII(exchange).toLowerCase();
  return Boolean(ascii && ascii.split(".").every((label) => DOMAIN_LABEL_PATTERN.test(label)));
}

async function hasImplicitMailExchange(domain) {
  const results = await Promise.all(
    [resolve4, resolve6].map(async (resolveAddress) => {
      try {
        const records = await withDnsTimeout(() => resolveAddress(domain));
        return records.length > 0 ? "found" : "missing";
      } catch (error) {
        return NO_RECORD_CODES.has(error?.code) ? "missing" : "unavailable";
      }
    })
  );

  return results.includes("found")
    ? "found"
    : results.includes("unavailable")
      ? "unavailable"
      : "missing";
}

export async function validateEmailDomain(email) {
  const domain = email.slice(email.lastIndexOf("@") + 1);

  if (isDisposableEmailDomain(domain)) {
    return {
      ok: false,
      code: "EMAIL_DISPOSABLE",
      error: "Temporary email addresses are not allowed.",
    };
  }

  let mxRecords;
  try {
    mxRecords = await withDnsTimeout(() => resolveMx(domain));
  } catch (error) {
    if (error?.code === "ENOTFOUND") {
      return {
        ok: false,
        code: "EMAIL_DOMAIN_INVALID",
        error: "This email domain does not appear to accept email.",
      };
    }
    if (error?.code !== "ENODATA") {
      return { ok: true, dnsUnavailable: true };
    }
    mxRecords = [];
  }

  if (mxRecords.length > 0) {
    if (mxRecords.some(isValidMxRecord)) {
      return { ok: true };
    }
    return {
      ok: false,
      code: "EMAIL_DOMAIN_NO_MAIL",
      error: "This email domain does not appear to accept email.",
    };
  }

  const implicitMail = await hasImplicitMailExchange(domain);
  if (implicitMail === "found") {
    return { ok: true };
  }
  if (implicitMail === "unavailable") {
    return { ok: true, dnsUnavailable: true };
  }

  return {
    ok: false,
    code: "EMAIL_DOMAIN_NO_MAIL",
    error: "This email domain does not appear to accept email.",
  };
}
