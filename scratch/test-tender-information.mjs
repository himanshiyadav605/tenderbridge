import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getTenderById } from "../data/tenders.js";
import {
  getCatalogueTenderById,
  getCatalogueTenderPage,
  mapGemTender,
  mapStoredTender,
} from "../lib/tender-data.js";
import {
  getTenderDocuments,
  getTenderFieldMissingLabel,
  getTenderFieldInfo,
  getTenderLifecycle,
  parseTenderDate,
} from "../lib/tender-information.js";

describe("universal tender information", () => {
  it("maps GeM quantity and preserves the original document link", () => {
    const tender = mapGemTender({
      officialTenderId: "BID-1",
      title: "Test item tender",
      quantity: 24,
      quantityUnit: "units",
      documentUrl: "https://bidplus.gem.gov.in/document.pdf",
      submissionDeadline: new Date("2027-01-01T10:00:00Z"),
    });

    assert.equal(tender.quantity, 24);
    assert.equal(tender.quantityUnit, "units");
    assert.deepEqual(getTenderDocuments(tender), [
      {
        title: "Tender PDF",
        url: "https://bidplus.gem.gov.in/document.pdf",
      },
    ]);
    assert.equal(
      getTenderFieldInfo(tender, "estimatedValue").status,
      "Not Yet Processed"
    );
  });

  it("exposes stored CPPP eligibility and financial facts without creating document links", () => {
    const tender = getTenderById("tnd-007");

    assert.equal(tender.source, "CPPP");
    assert.ok(tender.eligibilityRequirements.length > 0);
    assert.equal(tender.emd, 67571);
    assert.deepEqual(getTenderDocuments(tender), []);
  });

  it("maps a stored CPPP record and keeps its source document URL", () => {
    const tender = mapStoredTender({
      source: "CPPP",
      officialTenderId: "CPPP/2026/42",
      title: "Stored CPPP service tender",
      documentUrl: "https://procurement.example.test/notice.pdf",
      extractionData: {
        fields: {
          eligibilityRequirements: {
            value: [{ criterion: "Experience", requirement: "Prior experience required" }],
            status: "extracted",
          },
        },
        eligibilityRequirements: [{ criterion: "Experience", requirement: "Prior experience required" }],
      },
    });

    assert.equal(tender.source, "CPPP");
    assert.equal(tender.id.startsWith("cppp-"), true);
    assert.equal(tender.documentUrl, "https://procurement.example.test/notice.pdf");
    assert.equal(tender.eligibilityRequirements[0].criterion, "Experience");
  });

  it("uses the same stored CPPP tender for catalogue and detail lookups", async () => {
    const record = {
      source: "CPPP",
      officialTenderId: "CPPP/CONSISTENCY/1",
      title: "Consistent stored tender",
      estimatedValue: 150000,
      submissionDeadline: new Date("2027-01-01T10:00:00Z"),
      lastFetchedAt: new Date("2026-12-09T00:00:00Z"),
    };
    const query = {
      select() { return this; },
      sort() { return this; },
      skip() { return this; },
      limit() { return this; },
      lean: async () => [record],
    };
    const dependencies = {
      connectDB: async () => {},
      TenderModel: {
        countDocuments: async (filter) =>
          filter.source === "GEM" ? 0 : 1,
        find: () => query,
        findOne: () => ({ lean: async () => record }),
      },
    };

    const page = await getCatalogueTenderPage(1, dependencies);
    const listedTender = page.tenders.find(
      (tender) => tender.officialTenderId === record.officialTenderId
    );
    assert.ok(listedTender, JSON.stringify({
      dataUnavailable: page.dataUnavailable,
      count: page.totalCount,
      tenders: page.tenders.map((tender) => tender.officialTenderId),
    }));
    const detailTender = await getCatalogueTenderById(
      listedTender.id,
      dependencies
    );

    assert.equal(detailTender.id, listedTender.id);
    assert.equal(detailTender.estimatedValue, listedTender.estimatedValue);
    assert.equal(detailTender.submissionDeadline, listedTender.submissionDeadline);
  });

  it("keeps disclosure, review, inaccessible, and stale-extraction states distinct", () => {
    const tender = {
      extractionStatus: "not_yet_processed",
      extractionData: {
        fields: {
          value: { value: null, status: "not_disclosed" },
          eligibility: { value: "Review this condition", status: "requires_review" },
          scannedField: { value: null, status: "document_inaccessible" },
        },
      },
    };

    assert.equal(getTenderFieldInfo(tender, "value").status, "Not Disclosed");
    assert.equal(getTenderFieldInfo(tender, "eligibility").status, "Requires Review");
    assert.equal(getTenderFieldInfo(tender, "scannedField").status, "Document Inaccessible");
    const staleTender = {
      documentUrl: "https://example.test/updated.pdf",
      extractionDocumentUrl: "https://example.test/old.pdf",
      extractionData: {
        fields: {
          olderValue: { value: "stale", status: "extracted" },
        },
      },
    };
    assert.equal(getTenderFieldInfo(staleTender, "olderValue", "stale").value, null);
    assert.equal(getTenderFieldInfo(staleTender, "olderValue", "stale").status, "Not Yet Processed");
  });

  it("supports verified, not-found, and extraction-failed field outcomes", () => {
    const tender = {
      extractionData: {
        fields: {
          verifiedValue: { value: "Approved", verificationStatus: "verified" },
          absentValue: { value: null, status: "not_found_in_document" },
          failedValue: { value: null, status: "extraction_failed" },
        },
      },
    };

    assert.equal(getTenderFieldInfo(tender, "verifiedValue").status, "Verified");
    assert.equal(getTenderFieldInfo(tender, "absentValue").status, "Not Found in Document");
    assert.equal(getTenderFieldInfo(tender, "failedValue").status, "Extraction Failed");
  });

  it("marks extraction stale when any original document URL changes", () => {
    const tender = {
      documentUrl: "https://procurement.gov.in/main.pdf",
      documents: [
        { title: "BOQ", url: "https://procurement.gov.in/new-boq.xlsx" },
      ],
      extractionDocumentUrls: [
        "https://procurement.gov.in/main.pdf",
        "https://procurement.gov.in/old-boq.xlsx",
      ],
      extractionData: {
        fields: {
          quantityBreakdown: {
            value: [{ itemName: "Old BOQ item" }],
            status: "extracted",
          },
        },
      },
    };

    assert.equal(getTenderFieldInfo(tender, "quantityBreakdown").value, null);
    assert.equal(
      getTenderFieldInfo(tender, "quantityBreakdown").status,
      "Not Yet Processed"
    );
  });

  it("uses explicit missing-value text and does not treat an unknown deadline as open", () => {
    const tender = {
      extractionStatus: "not_yet_processed",
      valueDisclosureStatus: "not_disclosed",
    };

    assert.equal(getTenderFieldMissingLabel(tender, "estimatedValue"), "Not disclosed");
    assert.equal(getTenderFieldMissingLabel(tender, "quantity"), "Not extracted");
    assert.equal(getTenderLifecycle({}, new Date("2026-12-09T12:00:00Z")), "Unknown");
  });

  it("does not apply the global review state to fields with no extraction result", () => {
    const tender = {
      extractionStatus: "requires_review",
      extractionData: {
        fields: {
          emd: { value: 25000, status: "requires_review" },
        },
      },
    };

    assert.equal(getTenderFieldInfo(tender, "submissionDeadline").status, "Not Yet Processed");
    assert.equal(getTenderFieldMissingLabel(tender, "submissionDeadline"), "Not extracted");
  });

  it("distinguishes open, upcoming, and expired opportunities by publication and deadline", () => {
    const now = new Date("2026-12-09T12:00:00Z");

    assert.equal(
      getTenderLifecycle({ submissionDeadline: "2026-12-10T12:00:00Z" }, now),
      "Open"
    );
    assert.equal(
      getTenderLifecycle(
        { publishedAt: "2026-12-10T12:00:00Z", submissionDeadline: "2026-12-20T12:00:00Z" },
        now
      ),
      "Upcoming"
    );
    assert.equal(
      getTenderLifecycle({ submissionDeadline: "2026-12-08T12:00:00Z" }, now),
      "Expired"
    );
  });

  it("interprets date-only and naive timestamps in IST while preserving explicit offsets", () => {
    const endOfDayDeadline = parseTenderDate("2026-12-10", { endOfDay: true });
    assert.equal(endOfDayDeadline.toISOString(), "2026-12-10T18:29:59.999Z");

    const startOfDayPublication = parseTenderDate("2026-12-10", { endOfDay: false });
    assert.equal(startOfDayPublication.toISOString(), "2026-12-09T18:30:00.000Z");

    const naiveIstDeadline = parseTenderDate("2026-11-28T15:00:00", { endOfDay: true });
    assert.equal(naiveIstDeadline.toISOString(), "2026-11-28T09:30:00.000Z");

    const explicitUtc = parseTenderDate("2026-12-10T10:00:00Z", { endOfDay: true });
    assert.equal(explicitUtc.toISOString(), "2026-12-10T10:00:00.000Z");

    assert.equal(
      getTenderLifecycle(
        { submissionDeadline: "2026-12-10" },
        new Date("2026-12-10T22:00:00+05:30")
      ),
      "Open"
    );
    assert.equal(
      getTenderLifecycle(
        { submissionDeadline: "2026-12-10" },
        new Date("2026-12-11T00:00:01+05:30")
      ),
      "Expired"
    );
    assert.equal(
      getTenderLifecycle(
        { submissionDeadline: "2026-11-28T15:00:00" },
        new Date("2026-11-28T09:29:00Z")
      ),
      "Open"
    );
    assert.equal(
      getTenderLifecycle(
        { submissionDeadline: "2026-11-28T15:00:00" },
        new Date("2026-11-28T09:31:00Z")
      ),
      "Expired"
    );
  });

  it("sorts all tenders by Open, Upcoming, Expired, and Unknown before pagination", async () => {
    const now = new Date("2026-12-10T12:00:00+05:30");
    const storedRecords = [
      {
        source: "GEM",
        officialTenderId: "GEM/UNKNOWN/OLD",
        title: "Unknown older fetch",
        submissionDeadline: null,
        lastFetchedAt: new Date("2026-12-08T10:00:00Z"),
      },
      {
        source: "GEM",
        officialTenderId: "GEM/UNKNOWN/NEW",
        title: "Unknown newer fetch",
        submissionDeadline: null,
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        source: "GEM",
        officialTenderId: "GEM/EXPIRED/DEC-09",
        title: "Expired recently",
        submissionDeadline: new Date("2026-12-09T12:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        source: "GEM",
        officialTenderId: "GEM/EXPIRED/NOV-27",
        title: "Expired earlier",
        submissionDeadline: new Date("2026-11-27T12:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        source: "GEM",
        officialTenderId: "GEM/UPCOMING/DEC-12",
        title: "Upcoming second pub",
        publishedAt: new Date("2026-12-12T09:00:00+05:30"),
        submissionDeadline: new Date("2026-12-22T15:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        source: "GEM",
        officialTenderId: "GEM/UPCOMING/DEC-11",
        title: "Upcoming first pub",
        publishedAt: new Date("2026-12-11T09:00:00+05:30"),
        submissionDeadline: new Date("2026-12-28T15:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        source: "GEM",
        officialTenderId: "GEM/OPEN/DEC-11-EARLY",
        title: "Open earliest stored",
        publishedAt: new Date("2026-12-09T09:00:00+05:30"),
        submissionDeadline: new Date("2026-12-11T09:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        source: "GEM",
        officialTenderId: "GEM/OPEN/DEC-15",
        title: "Open middle stored",
        submissionDeadline: new Date("2026-12-15T09:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        source: "GEM",
        officialTenderId: "GEM/OPEN/DEC-25",
        title: "Open latest stored",
        submissionDeadline: new Date("2026-12-25T09:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        source: "GEM",
        officialTenderId: "GEM/OPEN/DEC-11-TIE-B",
        title: "Open tie B",
        submissionDeadline: new Date("2026-12-11T09:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        source: "GEM",
        officialTenderId: "GEM/OPEN/DEC-11-TIE-A",
        title: "Open tie A",
        submissionDeadline: new Date("2026-12-11T09:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
    ];
    const query = {
      select() { return this; },
      sort() { return this; },
      lean: async () => storedRecords,
    };
    const dependencies = {
      now,
      connectDB: async () => {},
      TenderModel: {
        countDocuments: async () => storedRecords.length,
        find: () => query,
      },
    };

    const page1 = await getCatalogueTenderPage(1, dependencies);
    const page2 = await getCatalogueTenderPage(2, dependencies);

    assert.equal(page1.page, 1);
    assert.equal(page1.totalCount, 18);
    assert.equal(page1.totalPages, 2);
    assert.equal(page1.hasPrevious, false);
    assert.equal(page1.hasNext, true);
    assert.equal(page1.tenders.length, 12);

    assert.equal(page2.page, 2);
    assert.equal(page2.hasPrevious, true);
    assert.equal(page2.hasNext, false);
    assert.equal(page2.tenders.length, 6);

    const allIds = [...page1.tenders, ...page2.tenders].map(
      (tender) => tender.officialTenderId || tender.id
    );
    assert.equal(new Set(allIds).size, 18);
    assert.deepEqual(allIds, [
      // Open (earliest submissionDeadline first, IST end-of-day for date-only)
      "tnd-001", // 2026-12-10
      "GEM/OPEN/DEC-11-EARLY", // 2026-12-11 09:00 IST (tie sorted by ID)
      "GEM/OPEN/DEC-11-TIE-A",
      "GEM/OPEN/DEC-11-TIE-B",
      "GEM/OPEN/DEC-15", // 2026-12-15
      "tnd-006", // 2026-12-18
      "tnd-004", // 2026-12-20
      "GEM/OPEN/DEC-25", // 2026-12-25
      // Upcoming (earliest publication date first)
      "GEM/UPCOMING/DEC-11",
      "GEM/UPCOMING/DEC-12",
      // Expired (most recently expired first)
      "GEM/EXPIRED/DEC-09", // 2026-12-09
      "tnd-002", // 2026-12-05
      "tnd-005", // 2026-12-01
      "tnd-003", // 2026-11-30
      "tnd-007", // 2026-11-28 15:00 IST
      "GEM/EXPIRED/NOV-27", // 2026-11-27
      // Unknown (most recently fetched first)
      "GEM/UNKNOWN/NEW",
      "GEM/UNKNOWN/OLD",
    ]);
  });

  it("uses two-phase lightweight loading across three pages, preserves deterministic ordering regardless of $in order, and handles concurrent deletions", async () => {
    const now = new Date("2026-12-10T12:00:00+05:30");
    const lightweightFields =
      "_id source officialTenderId publishedAt submissionDeadline lastFetchedAt sourceFetchedAt";

    // 20 stored records + 7 static DEMO_TENDERS = 27 total across 3 pages (12, 12, 3)
    const storedDocs = [
      // Open stored (interleaved around tnd-001 [Dec 10], tnd-006 [Dec 18], tnd-004 [Dec 20])
      {
        _id: "obj-01",
        source: "GEM",
        officialTenderId: "GEM/P1/OPEN-DEC11-A",
        title: "Open Dec 11 A",
        submissionDeadline: new Date("2026-12-11T09:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        _id: "obj-02",
        source: "GEM",
        officialTenderId: "GEM/P1/OPEN-DEC12",
        title: "Open Dec 12",
        submissionDeadline: new Date("2026-12-12T09:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        _id: "obj-03",
        source: "GEM",
        officialTenderId: "GEM/P1/OPEN-DEC13",
        title: "Open Dec 13",
        submissionDeadline: new Date("2026-12-13T09:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        _id: "obj-04",
        source: "GEM",
        officialTenderId: "GEM/P1/OPEN-DEC14",
        title: "Open Dec 14",
        submissionDeadline: new Date("2026-12-14T09:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        _id: "obj-05",
        source: "GEM",
        officialTenderId: "GEM/P1/OPEN-DEC15",
        title: "Open Dec 15",
        submissionDeadline: new Date("2026-12-15T09:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        _id: "obj-06",
        source: "GEM",
        officialTenderId: "GEM/P1/OPEN-DEC16",
        title: "Open Dec 16",
        submissionDeadline: new Date("2026-12-16T09:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        _id: "obj-07",
        source: "GEM",
        officialTenderId: "GEM/P1/OPEN-DEC17",
        title: "Open Dec 17",
        submissionDeadline: new Date("2026-12-17T09:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        _id: "obj-08",
        source: "GEM",
        officialTenderId: "GEM/P1/OPEN-DEC19",
        title: "Open Dec 19",
        submissionDeadline: new Date("2026-12-19T09:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        _id: "obj-09",
        source: "GEM",
        officialTenderId: "SHARED/TIE-01",
        title: "Equal sort key GEM",
        submissionDeadline: new Date("2026-12-22T09:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        _id: "obj-10",
        source: "CPPP",
        officialTenderId: "SHARED/TIE-01",
        title: "Equal sort key CPPP",
        submissionDeadline: new Date("2026-12-22T09:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      // Upcoming (publishedAt ordering, then submissionDeadline)
      {
        _id: "obj-11",
        source: "GEM",
        officialTenderId: "GEM/UP-DEC12-LATE",
        title: "Upcoming Dec 12 late deadline",
        publishedAt: new Date("2026-12-12T09:00:00+05:30"),
        submissionDeadline: new Date("2026-12-29T09:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        _id: "obj-12",
        source: "GEM",
        officialTenderId: "GEM/UP-DEC12-EARLY",
        title: "Upcoming Dec 12 early deadline",
        publishedAt: new Date("2026-12-12T09:00:00+05:30"),
        submissionDeadline: new Date("2026-12-24T09:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        _id: "obj-13",
        source: "GEM",
        officialTenderId: "GEM/UP-DEC11",
        title: "Upcoming Dec 11",
        publishedAt: new Date("2026-12-11T09:00:00+05:30"),
        submissionDeadline: new Date("2026-12-28T09:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      // Expired stored (most recently expired first, mixed with tnd-002/005/003/007)
      {
        _id: "obj-14",
        source: "GEM",
        officialTenderId: "GEM/EXP-DEC09",
        title: "Expired Dec 09",
        submissionDeadline: new Date("2026-12-09T12:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        _id: "obj-15",
        source: "GEM",
        officialTenderId: "GEM/EXP-DEC03",
        title: "Expired Dec 03",
        submissionDeadline: new Date("2026-12-03T12:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        _id: "obj-16",
        source: "GEM",
        officialTenderId: "GEM/EXP-NOV27",
        title: "Expired Nov 27",
        submissionDeadline: new Date("2026-11-27T12:00:00+05:30"),
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      // Unknown / missing / invalid dates (most recently fetched first)
      {
        _id: "obj-17",
        source: "GEM",
        officialTenderId: "GEM/UNK-NULL-OLD",
        title: "Unknown null old",
        submissionDeadline: null,
        lastFetchedAt: new Date("2026-12-06T10:00:00Z"),
      },
      {
        _id: "obj-18",
        source: "GEM",
        officialTenderId: "GEM/UNK-INVALID-MID",
        title: "Unknown invalid date mid",
        publishedAt: "not-a-valid-date",
        submissionDeadline: "not-a-date",
        lastFetchedAt: new Date("2026-12-07T10:00:00Z"),
      },
      {
        _id: "obj-19",
        source: "GEM",
        officialTenderId: "GEM/UNK-EMPTY-NEW",
        title: "Unknown empty new",
        submissionDeadline: "",
        lastFetchedAt: new Date("2026-12-09T10:00:00Z"),
      },
      {
        _id: "obj-20",
        source: "GEM",
        officialTenderId: "GEM/UNK-NULL-NEWEST",
        title: "Unknown null newest",
        submissionDeadline: null,
        lastFetchedAt: new Date("2026-12-10T01:00:00Z"),
      },
    ];

    function projectDoc(doc, projection) {
      const fields = projection.trim().split(/\s+/);
      return Object.fromEntries(
        fields.filter((f) => f in doc).map((f) => [f, doc[f]])
      );
    }

    function createTwoPhaseModel({ deletedIds = new Set() } = {}) {
      const recordedCalls = [];
      return {
        recordedCalls,
        countDocuments: async (filter) =>
          filter.source === "GEM"
            ? storedDocs.filter((d) => d.source === "GEM").length
            : storedDocs.length,
        find: (filter = {}) => {
          const call = { filter, projection: null, sortSpec: null };
          recordedCalls.push(call);
          return {
            select(projection) {
              call.projection = projection;
              return this;
            },
            sort(sortSpec) {
              call.sortSpec = sortSpec;
              return this;
            },
            async lean() {
              if (filter && filter._id && Array.isArray(filter._id.$in)) {
                const requested = new Set(filter._id.$in.map(String));
                // Return matching full docs in REVERSE order to prove Map reconstruction
                return storedDocs
                  .filter((d) => requested.has(d._id) && !deletedIds.has(d._id))
                  .reverse()
                  .map((d) => projectDoc(d, call.projection));
              }
              return storedDocs.map((d) => projectDoc(d, call.projection));
            },
          };
        },
      };
    }

    const model = createTwoPhaseModel();
    const deps = { now, connectDB: async () => {}, TenderModel: model };

    const p1 = await getCatalogueTenderPage(1, deps);
    const p2 = await getCatalogueTenderPage(2, deps);
    const p3 = await getCatalogueTenderPage(3, deps);

    assert.equal(p1.totalCount, 27);
    assert.equal(p1.totalPages, 3);
    assert.equal(p1.tenders.length, 12);
    assert.equal(p2.tenders.length, 12);
    assert.equal(p3.tenders.length, 3);

    // Phase 1 and Phase 2 query assertions across pages
    // Page 1 has 9 stored + 3 static (tnd-001, tnd-006, tnd-004); Page 2 has 8 stored + 4 static; Page 3 has 3 stored
    assert.equal(model.recordedCalls.length, 6);
    for (const pageIdx of [0, 2, 4]) {
      assert.equal(model.recordedCalls[pageIdx].projection, lightweightFields);
      assert.deepEqual(model.recordedCalls[pageIdx].sortSpec, { _id: 1 });
    }
    const page1Phase2Ids = model.recordedCalls[1].filter._id.$in;
    const page2Phase2Ids = model.recordedCalls[3].filter._id.$in;
    const page3Phase2Ids = model.recordedCalls[5].filter._id.$in;
    assert.equal(page1Phase2Ids.length, 9);
    assert.equal(page2Phase2Ids.length, 8);
    assert.equal(page3Phase2Ids.length, 3);
    assert.ok(model.recordedCalls[1].projection.includes("title"));
    assert.ok(model.recordedCalls[1].projection.includes("extractionData"));

    const allIds = [...p1.tenders, ...p2.tenders, ...p3.tenders].map(
      (t) => `${t.source || "DEMO"}:${t.officialTenderId || t.id}`
    );
    assert.equal(new Set(allIds).size, 27);
    assert.deepEqual(allIds, [
      // Page 1 (12): Open earliest deadlines first (with static demo mixed cleanly)
      "DEMO:tnd-001", // 2026-12-10 EOD IST
      "GEM:GEM/P1/OPEN-DEC11-A",
      "GEM:GEM/P1/OPEN-DEC12",
      "GEM:GEM/P1/OPEN-DEC13",
      "GEM:GEM/P1/OPEN-DEC14",
      "GEM:GEM/P1/OPEN-DEC15",
      "GEM:GEM/P1/OPEN-DEC16",
      "GEM:GEM/P1/OPEN-DEC17",
      "DEMO:tnd-006", // 2026-12-18 EOD IST
      "GEM:GEM/P1/OPEN-DEC19",
      "DEMO:tnd-004", // 2026-12-20 EOD IST
      "CPPP:SHARED/TIE-01", // equal sort keys -> CPPP before GEM deterministically
      // Page 2 (12): Remaining Open, then Upcoming, then most recent Expired
      "GEM:SHARED/TIE-01",
      "GEM:GEM/UP-DEC11", // published Dec 11
      "GEM:GEM/UP-DEC12-EARLY", // published Dec 12, deadline Dec 24
      "GEM:GEM/UP-DEC12-LATE", // published Dec 12, deadline Dec 29
      "GEM:GEM/EXP-DEC09",
      "DEMO:tnd-002", // Dec 05
      "GEM:GEM/EXP-DEC03",
      "DEMO:tnd-005", // Dec 01
      "DEMO:tnd-003", // Nov 30
      "CPPP:tnd-007", // Nov 28 15:00 IST
      "GEM:GEM/EXP-NOV27",
      "GEM:GEM/UNK-NULL-NEWEST", // 2026-12-10 fetched
      // Page 3 (3): Remaining Unknown (most recently fetched first)
      "GEM:GEM/UNK-EMPTY-NEW", // 2026-12-09 fetched
      "GEM:GEM/UNK-INVALID-MID", // 2026-12-07 fetched
      "GEM:GEM/UNK-NULL-OLD", // 2026-12-06 fetched
    ]);

    // Out-of-range page clamps safely to last page
    const outOfRange = await getCatalogueTenderPage(50, deps);
    assert.equal(outOfRange.page, 3);
    assert.equal(outOfRange.tenders.length, 3);

    // Concurrent deletion between Phase 1 and Phase 2 omits deleted record gracefully without substituting
    const deletionModel = createTwoPhaseModel({ deletedIds: new Set(["obj-03"]) });
    const afterConcurrentDelete = await getCatalogueTenderPage(1, {
      now,
      connectDB: async () => {},
      TenderModel: deletionModel,
    });
    assert.equal(afterConcurrentDelete.tenders.length, 11);
    assert.equal(
      afterConcurrentDelete.tenders.some((t) => t.officialTenderId === "GEM/P1/OPEN-DEC13"),
      false
    );
    assert.equal(
      afterConcurrentDelete.tenders[0].id,
      "tnd-001"
    );
  });
});
