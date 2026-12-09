import connectDB from "./db.js";
import Tender from "../models/Tender.js";
import { getAllTenders, getTenderById } from "../data/tenders.js";
import { normalizeGemDocumentUrl } from "./gem-ingestion.js";
import {
  getTenderLifecycle,
  isTenderExtractionStale,
  parseTenderDate,
} from "./tender-information.js";

export { normalizeGemDocumentUrl };

const GEM_TENDER_PROJECTION = [
  "_id",
  "source",
  "officialTenderId",
  "externalId",
  "title",
  "bidType",
  "quantity",
  "quantityUnit",
  "ministryOrState",
  "department",
  "estimatedValue",
  "valueDisclosureStatus",
  "emd",
  "category",
  "location",
  "publishedAt",
  "submissionDeadline",
  "isHighValue",
  "isGlobalTender",
  "isLimitedTender",
  "currency",
  "documentUrl",
  "documents",
  "extractionStatus",
  "documentStatus",
  "extractionData",
  "extractionDocumentUrl",
  "extractionDocumentUrls",
  "extractionUpdatedAt",
  "portalUrl",
  "sourceFetchedAt",
  "lastFetchedAt",
].join(" ");
const ACCOUNT_DASHBOARD_GEM_LIMIT = 8;
const SUPPORTED_TENDER_SOURCES = ["GEM", "CPPP", "OTHER"];

function logPerformance(label, startedAt) {
  if (process.env.NODE_ENV === "development") {
    console.info(`[PERF] ${label}: ${Math.round(performance.now() - startedAt)}ms`);
  }
}

export function encodeGemInternalId(officialTenderId) {
  if (typeof officialTenderId !== "string" || !officialTenderId.trim()) return null;
  return `gem-${Buffer.from(officialTenderId, "utf8").toString("base64url")}`;
}

export function decodeGemInternalId(internalId) {
  if (typeof internalId !== "string" || !internalId.startsWith("gem-")) return null;
  const encoded = internalId.slice(4);
  if (!encoded || !/^[A-Za-z0-9_-]+$/.test(encoded)) return null;

  try {
    const officialTenderId = Buffer.from(encoded, "base64url").toString("utf8");
    if (
      !officialTenderId ||
      Buffer.from(officialTenderId, "utf8").toString("base64url") !== encoded
    ) {
      return null;
    }
    return officialTenderId;
  } catch {
    return null;
  }
}

export function encodeStoredTenderId(source, officialTenderId) {
  if (source === "GEM") return encodeGemInternalId(officialTenderId);
  if (
    !SUPPORTED_TENDER_SOURCES.includes(source) ||
    typeof officialTenderId !== "string" ||
    !officialTenderId.trim()
  ) {
    return null;
  }
  return `${source.toLowerCase()}-${Buffer.from(officialTenderId, "utf8").toString("base64url")}`;
}

function decodeStoredTenderId(internalId) {
  if (typeof internalId !== "string") return null;
  for (const source of SUPPORTED_TENDER_SOURCES) {
    const prefix = `${source.toLowerCase()}-`;
    if (!internalId.startsWith(prefix)) continue;
    const encoded = internalId.slice(prefix.length);
    if (!/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
    try {
      const officialTenderId = Buffer.from(encoded, "base64url").toString("utf8");
      if (
        !officialTenderId ||
        Buffer.from(officialTenderId, "utf8").toString("base64url") !== encoded
      ) {
        return null;
      }
      return { source, officialTenderId };
    } catch {
      return null;
    }
  }
  return null;
}

function normalizeStoredDocumentUrl(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}


export function mapGemTender(record) {
  if (!record) return null;
  const currentDocumentUrl = normalizeGemDocumentUrl(record.documentUrl);
  const extractionIsStale = isTenderExtractionStale({
    ...record,
    documentUrl: currentDocumentUrl,
    extractionDocumentUrl: normalizeGemDocumentUrl(record.extractionDocumentUrl),
  });
  const extractionData = extractionIsStale ? null : record.extractionData;
  const extractionFields = extractionData?.fields || {};
  function extractedValue(key) {
    const field = extractionFields[key];
    return field && typeof field === "object" && "value" in field
      ? field.value
      : field ?? extractionData?.[key] ?? null;
  }
  function formatDate(value) {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  const submissionDeadline = formatDate(record.submissionDeadline);
  const publishedAt = formatDate(record.publishedAt);

  return {
    id: encodeGemInternalId(record.officialTenderId),
    source: "GEM",
    recordType: "real",
    officialTenderId: record.officialTenderId,
    externalId: record.externalId || null,
    title: record.title,
    bidType: record.bidType || null,
    quantity: record.quantity ?? extractedValue("quantity"),
    quantityUnit: record.quantityUnit || extractedValue("quantityUnit"),
    ministryOrState: record.ministryOrState || null,
    department: record.department || null,
    estimatedValue: record.estimatedValue ?? extractedValue("estimatedValue"),
    valueDisclosureStatus: record.valueDisclosureStatus || null,
    emd: record.emd ?? extractedValue("emd"),
    category: record.category || extractedValue("category"),
    location: record.location || extractedValue("location"),
    publishedAt,
    submissionDeadline,
    isHighValue: record.isHighValue ?? null,
    isGlobalTender: record.isGlobalTender ?? null,
    isLimitedTender: record.isLimitedTender ?? null,
    currency: record.currency || null,
    documentUrl: currentDocumentUrl,
    documents: Array.isArray(record.documents) ? record.documents : [],
    extractionStatus: extractionIsStale
      ? "not_yet_processed"
      : record.extractionStatus || "not_yet_processed",
    documentStatus: record.documentStatus || "available",
    extractionData: extractionData || null,
    eligibilityRequirements: Array.isArray(
      extractedValue("eligibilityRequirements")
    )
      ? extractedValue("eligibilityRequirements")
      : [],
    requiredSubmissionDocuments: Array.isArray(
      extractedValue("requiredSubmissionDocuments")
    )
      ? extractedValue("requiredSubmissionDocuments")
      : [],
    description:
      extractedValue("description") || record.title,
    extractionDocumentUrl: normalizeGemDocumentUrl(record.extractionDocumentUrl),
    extractionDocumentUrls: Array.isArray(record.extractionDocumentUrls)
      ? record.extractionDocumentUrls
      : [],
    extractionUpdatedAt: formatDate(record.extractionUpdatedAt),
    portalUrl: record.portalUrl || null,
    daysToClose: null,
    sourceFetchedAt: formatDate(record.sourceFetchedAt),
    lastFetchedAt: formatDate(record.lastFetchedAt),
    relevanceKeywords: [],
  };
}

export function mapStoredTender(record) {
  if (!record || !SUPPORTED_TENDER_SOURCES.includes(record.source)) return null;
  if (record.source === "GEM") return mapGemTender(record);
  const mapped = mapGemTender(record);
  if (!mapped) return null;
  const documentUrl = normalizeStoredDocumentUrl(record.documentUrl);
  const extractionDocumentUrl = normalizeStoredDocumentUrl(
    record.extractionDocumentUrl
  );
  const extractionIsStale = isTenderExtractionStale({
    ...record,
    documentUrl,
    extractionDocumentUrl,
  });
  return {
    ...mapped,
    id: encodeStoredTenderId(record.source, record.officialTenderId),
    source: record.source,
    documentUrl,
    documents: Array.isArray(record.documents)
      ? record.documents.map((document) => ({
          ...document,
          url: normalizeStoredDocumentUrl(document.url),
        }))
      : [],
    extractionStatus: extractionIsStale
        ? "not_yet_processed"
        : mapped.extractionStatus,
    extractionData: extractionIsStale ? null : mapped.extractionData,
    eligibilityRequirements: extractionIsStale
        ? []
        : mapped.eligibilityRequirements,
    requiredSubmissionDocuments: extractionIsStale
        ? []
        : mapped.requiredSubmissionDocuments,
    extractionDocumentUrl,
    portalUrl: normalizeStoredDocumentUrl(record.portalUrl) || record.portalUrl || null,
  };
}

export const CATALOGUE_TENDER_PAGE_SIZE = 12;

const LIGHTWEIGHT_CATALOGUE_PROJECTION =
  "_id source officialTenderId publishedAt submissionDeadline lastFetchedAt sourceFetchedAt";

const LIFECYCLE_SORT_RANK = {
  Open: 0,
  Upcoming: 1,
  Expired: 2,
  Unknown: 3,
};

function toTimestampOrNull(value, options) {
  const parsed = parseTenderDate(value, options);
  return parsed ? parsed.getTime() : null;
}

function compareNullableTimestamps(aValue, bValue, direction = "asc") {
  if (aValue === bValue) return 0;
  if (aValue === null) return 1;
  if (bValue === null) return -1;
  return direction === "desc" ? bValue - aValue : aValue - bValue;
}

function createSortableCatalogueEntry(record, isStatic, index, now) {
  const lifecycle = getTenderLifecycle(record, now);
  return {
    record,
    isStatic,
    index,
    lifecycle,
    rank: LIFECYCLE_SORT_RANK[lifecycle] ?? LIFECYCLE_SORT_RANK.Unknown,
    deadlineMs: toTimestampOrNull(record?.submissionDeadline, { endOfDay: true }),
    publishedMs: toTimestampOrNull(
      record?.publishedAt || record?.publicationDate,
      { endOfDay: false }
    ),
    fetchedMs: toTimestampOrNull(
      record?.lastFetchedAt || record?.sourceFetchedAt,
      { endOfDay: false }
    ),
    tieId: String(record?.officialTenderId || record?.tenderId || record?.id || ""),
    tieSource: String(record?.source || ""),
    tieObjectId: record?._id ? String(record._id) : "",
  };
}

function compareCatalogueEntries(a, b) {
  if (a.rank !== b.rank) {
    return a.rank - b.rank;
  }

  if (a.lifecycle === "Open") {
    const deadlineDiff = compareNullableTimestamps(a.deadlineMs, b.deadlineMs, "asc");
    if (deadlineDiff !== 0) return deadlineDiff;
  } else if (a.lifecycle === "Upcoming") {
    const publishedDiff = compareNullableTimestamps(a.publishedMs, b.publishedMs, "asc");
    if (publishedDiff !== 0) return publishedDiff;
    const deadlineDiff = compareNullableTimestamps(a.deadlineMs, b.deadlineMs, "asc");
    if (deadlineDiff !== 0) return deadlineDiff;
  } else if (a.lifecycle === "Expired") {
    const deadlineDiff = compareNullableTimestamps(a.deadlineMs, b.deadlineMs, "desc");
    if (deadlineDiff !== 0) return deadlineDiff;
  } else {
    const fetchedDiff = compareNullableTimestamps(a.fetchedMs, b.fetchedMs, "desc");
    if (fetchedDiff !== 0) return fetchedDiff;
  }

  const fetchedTieDiff = compareNullableTimestamps(a.fetchedMs, b.fetchedMs, "desc");
  if (fetchedTieDiff !== 0) return fetchedTieDiff;

  if (a.tieId !== b.tieId) {
    return a.tieId < b.tieId ? -1 : 1;
  }
  if (a.tieSource !== b.tieSource) {
    return a.tieSource < b.tieSource ? -1 : 1;
  }
  if (a.tieObjectId !== b.tieObjectId) {
    return a.tieObjectId < b.tieObjectId ? -1 : 1;
  }

  return a.index - b.index;
}

function selectSortedCatalogueEntries(
  staticTenders,
  storedRecords,
  requestedPageNumber,
  now
) {
  const combinedEntries = [
    ...staticTenders.map((tender, index) =>
      createSortableCatalogueEntry(tender, true, index, now)
    ),
    ...storedRecords
      .filter((record) => record && SUPPORTED_TENDER_SOURCES.includes(record.source))
      .map((record, index) =>
        createSortableCatalogueEntry(
          record,
          false,
          staticTenders.length + index,
          now
        )
      ),
  ];

  combinedEntries.sort(compareCatalogueEntries);

  const totalCount = combinedEntries.length;
  const totalPages = Math.max(
    1,
    Math.ceil(totalCount / CATALOGUE_TENDER_PAGE_SIZE)
  );
  const page = Math.min(requestedPageNumber, totalPages);
  const startIndex = (page - 1) * CATALOGUE_TENDER_PAGE_SIZE;
  const pageEntries = combinedEntries.slice(
    startIndex,
    startIndex + CATALOGUE_TENDER_PAGE_SIZE
  );

  return {
    pageEntries,
    page,
    totalPages,
    totalCount,
  };
}

function buildSortedCataloguePage(staticTenders, storedRecords, requestedPageNumber, now) {
  const selection = selectSortedCatalogueEntries(
    staticTenders,
    storedRecords,
    requestedPageNumber,
    now
  );
  const tenders = selection.pageEntries
    .map((entry) => (entry.isStatic ? entry.record : mapStoredTender(entry.record)))
    .filter(Boolean);

  return {
    tenders,
    page: selection.page,
    totalPages: selection.totalPages,
    totalCount: selection.totalCount,
  };
}

function buildHydratedCataloguePage(pageEntries, hydratedDocs) {
  // Reconstruct sorted page order using _id Map rather than MongoDB $in order.
  // Records deleted between Phase 1 and Phase 2 are omitted safely without throwing.
  const hydratedById = new Map(
    hydratedDocs.map((doc) => [String(doc._id), doc])
  );

  return pageEntries
    .map((entry) => {
      if (entry.isStatic) {
        return entry.record;
      }
      if (entry.record?._id === undefined || entry.record?._id === null) {
        return null;
      }
      const doc = hydratedById.get(String(entry.record._id));
      return doc ? mapStoredTender(doc) : null;
    })
    .filter(Boolean);
}

function getErrorMetadata(error) {
  const metadata = {
    errorName: error instanceof Error ? error.name : "UnknownError",
    mongoUriConfigured: Boolean(process.env.MONGODB_URI),
  };
  if (Number.isSafeInteger(error?.code)) {
    metadata.errorCode = error.code;
  } else if (typeof error?.code === "string" && /^[A-Z0-9_]{1,64}$/.test(error.code)) {
    metadata.errorCode = error.code;
  }
  return metadata;
}

export async function getCatalogueTenderPage(requestedPage = 1, dependencies = {}) {
  const startedAt = performance.now();
  const requestedPageNumber =
    Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const now = dependencies.now instanceof Date ? dependencies.now : new Date();
  const staticTenders = getAllTenders();
  const connect = dependencies.connectDB || connectDB;
  const TenderModel = dependencies.TenderModel || Tender;
  let stage = "MongoDB connection";

  try {
    const connectionStartedAt = performance.now();
    await connect();
    logPerformance("Tender catalogue MongoDB connection", connectionStartedAt);

    stage = "Tender count query";
    const countStartedAt = performance.now();
    const [totalStoredCount, gemCount] = await Promise.all([
      TenderModel.countDocuments({ source: { $in: SUPPORTED_TENDER_SOURCES } }),
      TenderModel.countDocuments({ source: "GEM" }),
    ]);
    logPerformance("Tender catalogue count", countStartedAt);

    let sortedPage;

    if (totalStoredCount === 0) {
      stage = "Tender result mapping";
      sortedPage = buildSortedCataloguePage(
        staticTenders,
        [],
        requestedPageNumber,
        now
      );
    } else if (totalStoredCount <= CATALOGUE_TENDER_PAGE_SIZE) {
      const queryStartedAt = performance.now();
      stage = "Tender page query";
      const storedRecords = await TenderModel.find({
        source: { $in: SUPPORTED_TENDER_SOURCES },
      })
        .select(GEM_TENDER_PROJECTION)
        .sort({ _id: 1 })
        .lean();
      logPerformance("Tender catalogue page query", queryStartedAt);

      stage = "Tender result mapping";
      sortedPage = buildSortedCataloguePage(
        staticTenders,
        storedRecords,
        requestedPageNumber,
        now
      );
    } else {
      const queryStartedAt = performance.now();
      stage = "Tender page query";
      const lightweightRecords = await TenderModel.find({
        source: { $in: SUPPORTED_TENDER_SOURCES },
      })
        .select(LIGHTWEIGHT_CATALOGUE_PROJECTION)
        .sort({ _id: 1 })
        .lean();
      logPerformance("Tender catalogue sort-key query", queryStartedAt);

      stage = "Tender result mapping";
      const selection = selectSortedCatalogueEntries(
        staticTenders,
        lightweightRecords,
        requestedPageNumber,
        now
      );
      const pageStoredIds = selection.pageEntries
        .filter(
          (entry) =>
            !entry.isStatic &&
            entry.record?._id !== undefined &&
            entry.record?._id !== null
        )
        .map((entry) => entry.record._id);

      let hydratedDocs = [];
      if (pageStoredIds.length > 0) {
        const hydrationStartedAt = performance.now();
        stage = "Tender page query";
        hydratedDocs = await TenderModel.find({
          _id: { $in: pageStoredIds },
        })
          .select(GEM_TENDER_PROJECTION)
          .lean();
        logPerformance("Tender catalogue page hydration query", hydrationStartedAt);
      }

      stage = "Tender result mapping";
      sortedPage = {
        tenders: buildHydratedCataloguePage(selection.pageEntries, hydratedDocs),
        page: selection.page,
        totalPages: selection.totalPages,
        totalCount: selection.totalCount,
      };
    }

    logPerformance("Tender catalogue data load", startedAt);
    return {
      tenders: sortedPage.tenders,
      page: sortedPage.page,
      totalPages: sortedPage.totalPages,
      totalCount: sortedPage.totalCount,
      liveGemCount: gemCount,
      hasPrevious: sortedPage.page > 1,
      hasNext: sortedPage.page < sortedPage.totalPages,
      dataUnavailable: false,
    };
  } catch (error) {
    const failureType =
      stage === "Tender result mapping" ? "mapping" : "database";
    console.error(
      failureType === "mapping"
        ? "[Tender catalogue] Stored tender result mapping failed."
        : "[Tender catalogue] Live MongoDB retrieval failed.",
      {
        stage,
        ...getErrorMetadata(error),
      }
    );
    logPerformance("Tender catalogue fallback", startedAt);

    const fallbackPage = buildSortedCataloguePage(staticTenders, [], 1, now);
    return {
      tenders: fallbackPage.tenders,
      page: 1,
      totalPages: fallbackPage.totalPages,
      totalCount: fallbackPage.totalCount,
      liveGemCount: null,
      dataUnavailableReason: failureType,
      hasPrevious: false,
      hasNext: false,
      dataUnavailable: true,
    };
  }
}

export async function getAccountDashboardTenders() {
  const startedAt = performance.now();
  const staticTenders = getAllTenders();

  try {
    const connectionStartedAt = performance.now();
    await connectDB();
    logPerformance("Account tender MongoDB connection", connectionStartedAt);

    const [records, estimatedGemCount] = await Promise.all([
      (async () => {
        const queryStartedAt = performance.now();
        const result = await Tender.find({ source: "GEM" })
          .select(GEM_TENDER_PROJECTION)
          .sort({ submissionDeadline: 1, lastFetchedAt: -1 })
          .limit(ACCOUNT_DASHBOARD_GEM_LIMIT)
          .lean();
        logPerformance("Account tender query", queryStartedAt);
        return result;
      })(),
      (async () => {
        const countStartedAt = performance.now();
        const result = await Tender.estimatedDocumentCount();
        logPerformance("Account tender estimated count", countStartedAt);
        return result;
      })(),
    ]);

    const gemTenders = records.map(mapGemTender).filter(Boolean);
    const totalCount = staticTenders.length + estimatedGemCount;
    const omittedGemCount = Math.max(estimatedGemCount - gemTenders.length, 0);
    logPerformance("Account tender data total", startedAt);

    return {
      tenders: [...staticTenders, ...gemTenders],
      totalCount,
      omittedGemCount,
    };
  } catch (error) {
    console.error(
      "Failed to load account dashboard tender data.",
      error instanceof Error ? error.name : "Unknown error"
    );
    logPerformance("Account tender data fallback", startedAt);

    return {
      tenders: staticTenders,
      totalCount: staticTenders.length,
      omittedGemCount: 0,
    };
  }
}

export async function getCatalogueTenderById(id, dependencies = {}) {
  if (typeof id !== "string" || !id) return undefined;
  const staticTender = getTenderById(id);
  if (staticTender) return staticTender;
  const decodedId = decodeStoredTenderId(id);
  if (!decodedId) return undefined;

  try {
    const connect = dependencies.connectDB || connectDB;
    const TenderModel = dependencies.TenderModel || Tender;
    await connect();
    const record = await TenderModel.findOne({
      source: decodedId.source,
      officialTenderId: decodedId.officialTenderId,
    }).lean();
    return mapStoredTender(record);
  } catch {
    return undefined;
  }
}
