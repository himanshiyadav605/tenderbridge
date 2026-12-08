const ACTOR_ENDPOINT =
  "https://api.apify.com/v2/acts/themineworks~india-tenders-scraper/run-sync-get-dataset-items";

export class GemIngestionError extends Error {
  constructor(code, message, status) {
    super(message);
    this.name = "GemIngestionError";
    this.code = code;
    if (Number.isInteger(status)) this.status = status;
  }
}

function getSafeErrorCode(error) {
  const code = error?.code;
  if (Number.isSafeInteger(code)) return code;
  if (typeof code === "string" && /^[A-Z0-9_]{1,64}$/.test(code)) return code;
  return undefined;
}

function getWriteCount(result, key) {
  const count = result?.[key];
  return Number.isSafeInteger(count) && count >= 0 ? count : 0;
}

function recordBulkWriteResult(summary, result, operationCount) {
  const inserted = getWriteCount(result, "upsertedCount");
  const matched = getWriteCount(result, "matchedCount");
  const persisted = Math.min(operationCount, inserted + matched);
  const failed = operationCount - persisted;

  summary.inserted += inserted;
  summary.matched += matched;
  summary.persisted += persisted;
  summary.persistenceFailures += failed;
  summary.failed += failed;
}

export function getGemIngestionOutcome(summary) {
  const ok =
    summary.normalized > 0 &&
    summary.persisted === summary.normalized &&
    summary.failed === 0 &&
    !summary.persistenceOutcomeUnknown;
  let error = null;

  if (!ok) {
    if (summary.normalized === 0) {
      error = "No usable live GeM records were returned.";
    } else if (summary.persistenceOutcomeUnknown) {
      error = "MongoDB did not confirm the persistence result.";
    } else if (summary.persisted > 0) {
      error = "Some GeM records could not be processed.";
    } else {
      error = "GeM records could not be persisted.";
    }
  }

  return {
    ok,
    partial: summary.persisted > 0 && !ok,
    status: ok ? 200 : 502,
    error,
  };
}

export function isAuthorizedCronRequest(request, cronSecret) {
  if (!cronSecret) return false;
  const authorization = request.headers?.get("authorization") || "";
  return authorization === `Bearer ${cronSecret}`;
}

export function parseIsoDate(value) {
  if (typeof value !== "string" || value.trim() === "") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function normalizeDaysToClose(value) {
  if (
    value === null ||
    value === undefined ||
    (typeof value === "string" && value.trim() === "")
  ) {
    return null;
  }

  const numericValue = typeof value === "string" ? Number(value.trim()) : value;
  return typeof numericValue === "number" && Number.isFinite(numericValue)
    ? numericValue
    : null;
}

export function normalizeGemDocumentUrl(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const trimmed = value.trim();
  if (trimmed.startsWith("//")) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
  } catch {
    if (trimmed.startsWith("/")) {
      const resolved = new URL(trimmed, "https://bidplus.gem.gov.in");
      if (resolved.origin === "https://bidplus.gem.gov.in") {
        return resolved.toString();
      }
    }
  }

  return null;
}

function optionalString(row, keys) {
  for (const key of keys) {
    if (typeof row[key] === "string" && row[key].trim()) {
      return row[key].trim();
    }
  }
  return null;
}

function optionalIdentifier(row, keys) {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isSafeInteger(value)) return String(value);
  }
  return null;
}

function optionalBoolean(row, keys) {
  for (const key of keys) {
    if (typeof row[key] === "boolean") return row[key];
  }
  return null;
}

function optionalQuantity(row) {
  if (
    row.quantity !== null &&
    row.quantity !== undefined &&
    (typeof row.quantity === "string" ||
      typeof row.quantity === "number" ||
      typeof row.quantity === "boolean")
  ) {
    return row.quantity;
  }
  return null;
}

export function normalizeGemTender(row, fetchedAt = new Date()) {
  if (!row || typeof row !== "object" || Array.isArray(row)) return null;
  if (row._type === "summary" || row._type === "info" || row._type === "error") return null;
  if (typeof row.source !== "string" || row.source.trim().toLowerCase() !== "gem") return null;

  const officialTenderId = optionalString(row, ["tender_id", "gem_bid_id", "reference_no"]);
  const title = typeof row.title === "string" ? row.title.trim() : "";
  if (!officialTenderId || !title) return null;

  const daysToClose = normalizeDaysToClose(row.days_to_close);

  return {
    source: "GEM",
    recordType: "real",
    officialTenderId,
    externalId: optionalIdentifier(row, ["gem_bid_id", "tender_id", "reference_no"]),
    title,
    bidType: optionalString(row, ["bid_type", "tender_type"]),
    quantity: optionalQuantity(row),
    ministryOrState: optionalString(row, ["ministry_or_state", "organisation", "organization"]),
    department: optionalString(row, ["department"]),
    publishedAt: parseIsoDate(row.published_at),
    submissionDeadline: parseIsoDate(
      row.bid_submission_end_at || row.submission_deadline
    ),
    isHighValue: optionalBoolean(row, ["is_high_value", "isHighValue"]),
    isGlobalTender: optionalBoolean(row, ["is_global_tender", "isGlobalTender"]),
    isLimitedTender: optionalBoolean(row, ["is_limited_tender", "isLimitedTender"]),
    currency: optionalString(row, ["currency"]),
    documentUrl: normalizeGemDocumentUrl(optionalString(row, ["document_url"])),
    portalUrl: optionalString(row, ["portal_url", "gem_url"]),
    daysToClose,
    sourceFetchedAt: fetchedAt,
    lastSeenAt: fetchedAt,
    lastFetchedAt: fetchedAt,
  };
}

export async function fetchGemTenderRows({
  token,
  fetchImpl = fetch,
  timeoutMs = 120000,
} = {}) {
  if (!token) {
    throw new GemIngestionError("APIFY_API_TOKEN_MISSING", "APIFY_API_TOKEN is required.");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let response;
    try {
      response = await fetchImpl(ACTOR_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sources: ["gem"],
          maxItems: 100,
          includeDetails: true,
          sortBy: "newest",
        }),
        signal: controller.signal,
      });
    } catch {
      if (controller.signal.aborted) {
        throw new GemIngestionError("APIFY_TIMEOUT", "Apify GeM ingestion timed out.");
      }
      throw new GemIngestionError("APIFY_REQUEST_FAILED", "Apify request failed.");
    }

    if (!response || !response.ok) {
      const status = Number.isInteger(response?.status) ? response.status : undefined;
      const code =
        status === 401 || status === 403
          ? "APIFY_AUTH_FAILED"
          : status === 429
            ? "APIFY_RATE_LIMITED"
            : status >= 500
              ? "APIFY_ACTOR_FAILED"
              : "APIFY_HTTP_ERROR";
      const statusText = status ? ` HTTP ${status}` : "";
      throw new GemIngestionError(
        code,
        `Apify GeM ingestion failed${statusText}.`,
        status
      );
    }

    let rows;
    try {
      rows = await response.json();
    } catch {
      if (controller.signal.aborted) {
        throw new GemIngestionError("APIFY_TIMEOUT", "Apify GeM ingestion timed out.");
      }
      throw new GemIngestionError("APIFY_INVALID_JSON", "Apify returned invalid JSON.");
    }

    if (!Array.isArray(rows)) {
      throw new GemIngestionError(
        "APIFY_INVALID_DATASET",
        "Apify did not return a dataset array."
      );
    }

    return rows;
  } catch (error) {
    if (error instanceof GemIngestionError) throw error;
    if (controller.signal.aborted) {
      throw new GemIngestionError("APIFY_TIMEOUT", "Apify GeM ingestion timed out.");
    }
    throw new GemIngestionError("APIFY_REQUEST_FAILED", "Apify request failed.");
  } finally {
    clearTimeout(timeout);
  }
}

export async function syncGemTenders(TenderModel, options = {}) {
  const rows = await fetchGemTenderRows(options);
  const fetchedAt = new Date();
  const summary = {
    received: rows.length,
    normalized: 0,
    persisted: 0,
    inserted: 0,
    matched: 0,
    skipped: 0,
    failed: 0,
    parseFailures: 0,
    persistenceFailures: 0,
    persistenceOutcomeUnknown: false,
    actorErrorRows: 0,
  };
  const operations = [];

  if (rows.length === 0) {
    console.warn("[GeM ingestion] Apify returned an empty dataset.");
  }

  for (const row of rows) {
    if (row && row._type === "error") {
      summary.actorErrorRows++;
      summary.failed++;
      continue;
    }

    let normalized;
    try {
      normalized = normalizeGemTender(row, fetchedAt);
    } catch (error) {
      summary.failed++;
      summary.parseFailures++;
      const errorName = error instanceof Error ? error.name : "UnknownError";
      const errorCode = getSafeErrorCode(error);
      console.error("[GeM ingestion] Failed to parse an actor row.", {
        errorName,
        errorCode,
      });
      continue;
    }

    if (!normalized) {
      summary.skipped++;
      continue;
    }

    summary.normalized++;
    operations.push({
      updateOne: {
        filter: {
          source: "GEM",
          officialTenderId: normalized.officialTenderId,
        },
        update: {
          $set: normalized,
          $setOnInsert: { firstSeenAt: fetchedAt },
        },
        upsert: true,
      },
    });
  }

  if (operations.length > 0) {
    try {
      const result = await TenderModel.bulkWrite(operations, {
        ordered: true,
        wtimeout: 60000,
      });
      recordBulkWriteResult(summary, result, operations.length);
    } catch (error) {
      recordBulkWriteResult(summary, error?.result || error, operations.length);
      const knownWriteErrors = Array.isArray(error?.writeErrors) ? error.writeErrors.length : 0;
      const validationErrors = Array.isArray(error?.mongoose?.validationErrors)
        ? error.mongoose.validationErrors.length
        : 0;
      const writeConcernError = Boolean(
        error?.writeConcernError || error?.result?.getWriteConcernError?.()
      );
      summary.persistenceOutcomeUnknown =
        writeConcernError ||
        (summary.persisted < operations.length &&
          knownWriteErrors + validationErrors === 0);
      const errorName = error instanceof Error ? error.name : "UnknownError";
      const errorCode = getSafeErrorCode(error);
      console.error("[GeM ingestion] MongoDB tender bulk persistence failed.", {
        errorName,
        errorCode,
        persisted: summary.persisted,
        persistenceFailures: summary.persistenceFailures,
        persistenceOutcomeUnknown: summary.persistenceOutcomeUnknown,
      });
    }
  }

  if (rows.length > 0 && summary.normalized === 0) {
    console.warn("[GeM ingestion] No actor rows matched the live GeM tender schema.", {
      received: summary.received,
      skipped: summary.skipped,
      actorErrorRows: summary.actorErrorRows,
    });
  }

  return summary;
}
