import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  fetchGemTenderRows,
  getGemIngestionOutcome,
  isAuthorizedCronRequest,
  normalizeDaysToClose,
  normalizeGemTender,
  syncGemTenders,
} from "../lib/gem-ingestion.js";
import {
  decodeGemInternalId,
  encodeGemInternalId,
  getCatalogueTenderPage,
  getCatalogueTenderById,
  mapGemTender,
  normalizeGemDocumentUrl,
} from "../lib/tender-data.js";
import { DEMO_TENDERS } from "../data/tenders.js";

describe("GeM detail routing IDs", () => {
  it("encodes an official ID containing multiple slashes as one URL-safe segment", () => {
    const officialTenderId = "GEM/2026/R/776986";
    const mapped = mapGemTender({
      source: "GEM",
      recordType: "real",
      officialTenderId,
      title: "High value bid",
    });

    assert.equal(mapped.officialTenderId, officialTenderId);
    assert.match(mapped.id, /^gem-[A-Za-z0-9_-]+$/);
    assert.equal(mapped.id.includes("/"), false);
    assert.equal(decodeGemInternalId(mapped.id), officialTenderId);
  });

  it("looks up the original official ID using the encoded internal ID", async () => {
    const officialTenderId = "GEM/2026/R/776986";
    const internalId = encodeGemInternalId(officialTenderId);
    let lookup;

    const result = await getCatalogueTenderById(internalId, {
      connectDB: async () => {},
      TenderModel: {
        findOne: (filter) => {
          lookup = filter;
          return {
            lean: async () => ({
              source: "GEM",
              recordType: "real",
              officialTenderId,
              title: "High value bid",
            }),
          };
        },
      },
    });

    assert.deepEqual(lookup, { source: "GEM", officialTenderId });
    assert.equal(result.officialTenderId, officialTenderId);
    assert.equal(result.id, internalId);
  });

  it("returns undefined for an invalid encoded GeM ID", async () => {
    assert.equal(await getCatalogueTenderById("gem-not!valid"), undefined);
    assert.equal(await getCatalogueTenderById("gem-%%%%"), undefined);
  });

  it("continues to resolve existing static tender IDs", async () => {
    const tender = await getCatalogueTenderById("tnd-007");
    assert.equal(tender.id, "tnd-007");
  });
});

describe("GeM tender normalization", () => {
  it("normalizes days_to_close without converting missing values to zero", () => {
    assert.equal(normalizeDaysToClose(null), null);
    assert.equal(normalizeDaysToClose(undefined), null);
    assert.equal(normalizeDaysToClose(""), null);
    assert.equal(normalizeDaysToClose("   "), null);
    assert.equal(normalizeDaysToClose(0), 0);
    assert.equal(normalizeDaysToClose(-2), -2);
    assert.equal(normalizeDaysToClose("12"), 12);
  });

  it("keeps department separate from ministry/state", () => {
    const mapped = mapGemTender({
      source: "GEM",
      recordType: "real",
      officialTenderId: "GEM/DEPARTMENT-TEST",
      title: "Department mapping test",
      ministryOrState: "Ministry of Test",
      department: null,
    });

    assert.equal(mapped.department, null);
    assert.equal(mapped.ministryOrState, "Ministry of Test");
  });

  it("normalizes relative and preserves absolute document URLs", () => {
    assert.equal(normalizeGemDocumentUrl("//attacker.example/document.pdf"), null);
    assert.equal(
      normalizeGemDocumentUrl("/showradocumentPdf/10215316"),
      "https://bidplus.gem.gov.in/showradocumentPdf/10215316"
    );
    assert.equal(
      normalizeGemDocumentUrl("https://mkp.gem.gov.in/document.pdf"),
      "https://mkp.gem.gov.in/document.pdf"
    );
    assert.equal(
      normalizeGemDocumentUrl("http://mkp.gem.gov.in/document.pdf"),
      "http://mkp.gem.gov.in/document.pdf"
    );
  });

  it("normalizes valid GeM records", () => {
    const normalized = normalizeGemTender({
      source: "gem",
      tender_id: "GEM/2026/B/123",
      gem_bid_id: 10155248,
      title: "Supply of agricultural testing kits",
      bid_type: "BID",
      quantity: 150,
      ministry_or_state: "Ministry of Agriculture",
      department: "Agriculture Department",
      published_at: "2026-11-24T09:30:00+05:30",
      bid_submission_end_at: "2026-11-30T15:00:00+05:30",
      is_high_value: false,
      is_global_tender: false,
      is_limited_tender: true,
      currency: "INR",
      document_url: "https://mkp.gem.gov.in/document.pdf",
      portal_url: "https://bidplus.gem.gov.in/bidding/bid/showbid/123",
      days_to_close: 7,
    });

    assert.equal(normalized.source, "GEM");
    assert.equal(normalized.recordType, "real");
    assert.equal(normalized.officialTenderId, "GEM/2026/B/123");
    assert.equal(normalized.externalId, "10155248");
    assert.equal(normalized.title, "Supply of agricultural testing kits");
    assert.ok(normalized.publishedAt instanceof Date);
    assert.ok(normalized.submissionDeadline instanceof Date);
  });

  it("keeps missing optional fields null", () => {
    const normalized = normalizeGemTender({
      source: "gem",
      tender_id: "GEM/EMPTY",
      title: "Limited bid",
    });

    assert.equal(normalized.department, null);
    assert.equal(normalized.ministryOrState, null);
    assert.equal(normalized.documentUrl, null);
    assert.equal(normalized.publishedAt, null);
  });

  it("rejects invalid tender IDs", () => {
    assert.equal(normalizeGemTender({ source: "gem", tender_id: "", title: "Bid" }), null);
    assert.equal(normalizeGemTender({ source: "gem", tender_id: "   ", title: "Bid" }), null);
  });

  it("filters summary, info, error, and non-GeM rows", () => {
    assert.equal(normalizeGemTender({ source: "gem", _type: "summary", tender_id: "A", title: "A" }), null);
    assert.equal(normalizeGemTender({ source: "gem", _type: "info", tender_id: "A", title: "A" }), null);
    assert.equal(normalizeGemTender({ source: "gem", _type: "error", tender_id: "A", title: "A" }), null);
    assert.equal(normalizeGemTender({ source: "central", tender_id: "A", title: "A" }), null);
  });
});

describe("GeM ingestion and sync", () => {
  it("sends the Apify token as a bearer header instead of a URL parameter", async () => {
    let requestUrl;
    let requestHeaders;
    await fetchGemTenderRows({
      token: "test-token",
      fetchImpl: async (url, init) => {
        requestUrl = url;
        requestHeaders = new Headers(init.headers);
        return { ok: true, json: async () => [] };
      },
    });

    assert.equal(requestUrl.includes("test-token"), false);
    assert.equal(requestHeaders.get("authorization"), "Bearer test-token");
  });

  it("keeps the timeout active while the response body is parsing", async () => {
    await assert.rejects(
      fetchGemTenderRows({
        token: "test-token",
        timeoutMs: 10,
        fetchImpl: async (_url, init) => ({
          ok: true,
          status: 200,
          json: () =>
            new Promise((resolve, reject) => {
              init.signal.addEventListener("abort", () => {
                reject(new Error("body aborted"));
              });
            }),
        }),
      }),
      /timed out/
    );
  });

  it("requests an array and rejects upstream failures", async () => {
    await assert.rejects(
      fetchGemTenderRows({
        token: "test-token",
        fetchImpl: async () => ({ ok: false, status: 500 }),
      }),
      /HTTP 500/
    );

    await assert.rejects(
      fetchGemTenderRows({
        token: "test-token",
        fetchImpl: async () => ({
          ok: true,
          json: async () => ({ not: "an array" }),
        }),
      }),
      /dataset array/
    );

    await assert.rejects(
      fetchGemTenderRows({
        token: "test-token",
        fetchImpl: async () => ({
          ok: true,
          json: async () => {
            throw new Error("sensitive actor response details");
          },
        }),
      }),
      (error) => error.code === "APIFY_INVALID_JSON"
    );

    await assert.rejects(
      fetchGemTenderRows({
        token: "test-token",
        fetchImpl: async () => ({ ok: false, status: 401 }),
      }),
      (error) => error.code === "APIFY_AUTH_FAILED"
    );
  });

  it("reports an empty actor dataset without writing or inventing records", async () => {
    const summary = await syncGemTenders(
      {
        bulkWrite() {
          throw new Error("No records should be persisted for an empty dataset.");
        },
      },
      {
        token: "test-token",
        fetchImpl: async () => ({ ok: true, json: async () => [] }),
      }
    );

    assert.equal(summary.received, 0);
    assert.equal(summary.normalized, 0);
    assert.equal(summary.persisted, 0);
    assert.equal(summary.inserted, 0);
    assert.equal(summary.failed, 0);
  });

  it("upserts an existing record without setting firstSeenAt again", async () => {
    let operations;
    let options;
    const TenderModel = {
      bulkWrite: async (receivedOperations, receivedOptions) => {
        operations = receivedOperations;
        options = receivedOptions;
        return { upsertedCount: 0, matchedCount: 1, modifiedCount: 0 };
      },
    };

    const summary = await syncGemTenders(TenderModel, {
      token: "test-token",
      fetchImpl: async () => ({
        ok: true,
        json: async () => [{
          source: "gem",
          tender_id: "GEM/UPDATE",
          title: "Updated bid title",
          department: "Updated department",
        }],
      }),
    });

    assert.equal(summary.normalized, 1);
    assert.equal(summary.persisted, 1);
    assert.equal(summary.matched, 1);
    assert.equal(summary.inserted, 0);
    assert.equal(options.ordered, true);
    assert.equal(options.wtimeout, 60000);
    assert.equal(operations[0].updateOne.update.$set.title, "Updated bid title");
    assert.ok(operations[0].updateOne.update.$setOnInsert.firstSeenAt instanceof Date);
  });

  it("inserts a new record without deleting historical records", async () => {
    let operation;
    const TenderModel = {
      bulkWrite: async (operations) => {
        operation = operations[0].updateOne;
        return { upsertedCount: 1, matchedCount: 0, modifiedCount: 0 };
      },
    };

    const summary = await syncGemTenders(TenderModel, {
      token: "test-token",
      fetchImpl: async () => ({
        ok: true,
        json: async () => [{
          source: "gem",
          tender_id: "GEM/NEW",
          title: "New bid",
        }],
      }),
    });

    assert.equal(summary.normalized, 1);
    assert.equal(summary.persisted, 1);
    assert.equal(summary.inserted, 1);
    assert.deepEqual(operation.filter, { source: "GEM", officialTenderId: "GEM/NEW" });
    assert.equal(operation.upsert, true);
    assert.equal(operation.update.$setOnInsert.firstSeenAt instanceof Date, true);
  });

  it("reports partial persistence failures without logging raw error messages", async () => {
    const persistenceError = new Error("contains details that must not be logged");
    persistenceError.name = "MongoBulkWriteError";
    persistenceError.code = 11000;
    persistenceError.result = {
      upsertedCount: 1,
      matchedCount: 1,
    };
    persistenceError.writeErrors = [{ index: 2 }];

    const originalConsoleError = console.error;
    const loggedArguments = [];
    console.error = (...args) => loggedArguments.push(args);

    let summary;
    try {
      summary = await syncGemTenders(
        {
          bulkWrite: async () => {
            throw persistenceError;
          },
        },
        {
          token: "test-token",
          fetchImpl: async () => ({
            ok: true,
            json: async () => [
              { source: "gem", tender_id: "GEM/PARTIAL-1", title: "First bid" },
              { source: "gem", tender_id: "GEM/PARTIAL-2", title: "Second bid" },
              { source: "gem", tender_id: "GEM/PARTIAL-3", title: "Third bid" },
            ],
          }),
        }
      );
    } finally {
      console.error = originalConsoleError;
    }

    assert.equal(summary.normalized, 3);
    assert.equal(summary.persisted, 2);
    assert.equal(summary.inserted, 1);
    assert.equal(summary.matched, 1);
    assert.equal(summary.persistenceFailures, 1);
    assert.equal(summary.persistenceOutcomeUnknown, false);
    assert.equal(summary.failed, 1);
    assert.equal(JSON.stringify(loggedArguments).includes(persistenceError.message), false);
  });

  it("marks persistence as unknown if MongoDB fails before returning write counts", async () => {
    const originalConsoleError = console.error;
    console.error = () => {};

    let summary;
    try {
      summary = await syncGemTenders(
        {
          bulkWrite: async () => {
            throw new Error("sensitive connection details");
          },
        },
        {
          token: "test-token",
          fetchImpl: async () => ({
            ok: true,
            json: async () => [
              { source: "gem", tender_id: "GEM/UNKNOWN-WRITE", title: "Unknown write outcome" },
            ],
          }),
        }
      );
    } finally {
      console.error = originalConsoleError;
    }

    assert.equal(summary.normalized, 1);
    assert.equal(summary.persisted, 0);
    assert.equal(summary.persistenceFailures, 1);
    assert.equal(summary.persistenceOutcomeUnknown, true);
    assert.equal(summary.failed, 1);
    assert.equal(getGemIngestionOutcome(summary).error, "MongoDB did not confirm the persistence result.");
  });

  it("marks the cron outcome as partial when some normalized records were not persisted", () => {
    assert.deepEqual(
      getGemIngestionOutcome({
        normalized: 3,
        persisted: 2,
        failed: 1,
      }),
      {
        ok: false,
        partial: true,
        status: 502,
        error: "Some GeM records could not be processed.",
      }
    );
  });

  it("counts actor error rows as failed while preserving successful writes", async () => {
    const summary = await syncGemTenders(
      {
        bulkWrite: async () => ({
          upsertedCount: 1,
          matchedCount: 0,
          modifiedCount: 0,
        }),
      },
      {
        token: "test-token",
        fetchImpl: async () => ({
          ok: true,
          json: async () => [
            { _type: "error", message: "do not log or return this response data" },
            { source: "gem", tender_id: "GEM/ACTOR-ROW", title: "Usable bid" },
          ],
        }),
      }
    );

    assert.equal(summary.received, 2);
    assert.equal(summary.normalized, 1);
    assert.equal(summary.persisted, 1);
    assert.equal(summary.actorErrorRows, 1);
    assert.equal(summary.skipped, 0);
    assert.equal(summary.failed, 1);
    assert.deepEqual(getGemIngestionOutcome(summary), {
      ok: false,
      partial: true,
      status: 502,
      error: "Some GeM records could not be processed.",
    });
  });

  it("reports non-empty actor output with no usable GeM rows", async () => {
    const summary = await syncGemTenders(
      {
        bulkWrite() {
          throw new Error("Unrecognized rows must not be persisted.");
        },
      },
      {
        token: "test-token",
        fetchImpl: async () => ({
          ok: true,
          json: async () => [
            { source: "central", tender_id: "CPPP/1", title: "Not GeM" },
            { _type: "summary", source: "gem", tender_id: "SUMMARY", title: "Summary" },
          ],
        }),
      }
    );

    assert.equal(summary.received, 2);
    assert.equal(summary.normalized, 0);
    assert.equal(summary.persisted, 0);
    assert.equal(summary.skipped, 2);
    assert.equal(summary.failed, 0);
    assert.deepEqual(getGemIngestionOutcome(summary), {
      ok: false,
      partial: false,
      status: 502,
      error: "No usable live GeM records were returned.",
    });
  });

  it("rejects unauthorized cron requests", () => {
    const request = { headers: new Headers({ authorization: "Bearer wrong" }) };
    assert.equal(isAuthorizedCronRequest(request, "correct-secret"), false);

    const authorized = { headers: new Headers({ authorization: "Bearer correct-secret" }) };
    assert.equal(isAuthorizedCronRequest(authorized, "correct-secret"), true);
  });

  it("does not alter demo records or invent GeM eligibility", () => {
    const before = JSON.stringify(DEMO_TENDERS);
    const mapped = mapGemTender({
      source: "GEM",
      recordType: "real",
      officialTenderId: "GEM/TEST",
      title: "GeM test bid",
      department: null,
      ministryOrState: null,
      publishedAt: null,
      submissionDeadline: null,
      lastFetchedAt: new Date("2026-11-25T00:00:00Z"),
    });

    assert.equal(JSON.stringify(DEMO_TENDERS), before);
    assert.deepEqual(mapped.eligibilityRequirements, []);
    assert.equal(mapped.category, null);
    assert.equal(mapped.location, null);
    assert.equal(mapped.estimatedValue, null);
  });
});

describe("GeM catalogue data availability", () => {
  it("maps live database records into the tender catalogue", async () => {
    const officialTenderId = "GEM/2026/CATALOGUE-TEST";
    const liveRecord = {
      source: "GEM",
      recordType: "real",
      officialTenderId,
      title: "Live catalogue test bid",
      submissionDeadline: new Date("2026-12-25T10:00:00Z"),
      lastFetchedAt: new Date("2026-12-09T00:00:00Z"),
    };
    const query = {
      select() {
        return this;
      },
      sort() {
        return this;
      },
      skip() {
        return this;
      },
      limit() {
        return this;
      },
      lean: async () => [liveRecord],
    };

    const result = await getCatalogueTenderPage(1, {
      connectDB: async () => {},
      TenderModel: {
        countDocuments: async () => 1,
        find: () => query,
      },
    });

    assert.equal(result.dataUnavailable, false);
    assert.equal(result.liveGemCount, 1);
    assert.ok(
      result.tenders.some(
        (tender) => tender.source === "GEM" && tender.officialTenderId === officialTenderId
      )
    );
  });

  it("returns sample tenders without marking the database unavailable when no live records exist", async () => {
    let queryCalled = false;
    const result = await getCatalogueTenderPage(1, {
      connectDB: async () => {},
      TenderModel: {
        countDocuments: async () => 0,
        find: () => {
          queryCalled = true;
          throw new Error("No query should be needed without live records.");
        },
      },
    });

    assert.equal(result.dataUnavailable, false);
    assert.equal(result.liveGemCount, 0);
    assert.equal(queryCalled, false);
    assert.equal(result.tenders.length, DEMO_TENDERS.length);
  });

  it("preserves the sample-data fallback and marks it unavailable when MongoDB fails", async () => {
    const result = await getCatalogueTenderPage(1, {
      connectDB: async () => {
        throw new Error("Mongo connection unavailable.");
      },
      TenderModel: {},
    });

    assert.equal(result.dataUnavailable, true);
    assert.equal(result.liveGemCount, null);
    assert.equal(result.dataUnavailableReason, "database");
    assert.equal(result.tenders.length, DEMO_TENDERS.length);
  });

  it("distinguishes tender mapping failures from MongoDB failures", async () => {
    const malformedRecord = {
      source: "GEM",
      officialTenderId: "GEM/MAPPING-FAILURE",
      title: "Malformed mapping test record",
    };
    Object.defineProperty(malformedRecord, "submissionDeadline", {
      get() {
        throw new Error("sensitive mapping details");
      },
    });

    const result = await getCatalogueTenderPage(1, {
      connectDB: async () => {},
      TenderModel: {
        countDocuments: async () => 1,
        find: () => ({
          select() {
            return this;
          },
          sort() {
            return this;
          },
          skip() {
            return this;
          },
          limit() {
            return this;
          },
          lean: async () => [malformedRecord],
        }),
      },
    });

    assert.equal(result.dataUnavailable, true);
    assert.equal(result.dataUnavailableReason, "mapping");
  });
});
