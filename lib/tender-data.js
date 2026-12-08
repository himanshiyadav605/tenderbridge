import connectDB from "./db.js";
import Tender from "../models/Tender.js";
import { getAllTenders, getTenderById } from "../data/tenders.js";
import { normalizeGemDocumentUrl } from "./gem-ingestion.js";

export { normalizeGemDocumentUrl };

const GEM_TENDER_PROJECTION = [
  "officialTenderId",
  "externalId",
  "title",
  "bidType",
  "quantity",
  "ministryOrState",
  "department",
  "publishedAt",
  "submissionDeadline",
  "isHighValue",
  "isGlobalTender",
  "isLimitedTender",
  "currency",
  "documentUrl",
  "portalUrl",
  "sourceFetchedAt",
  "lastFetchedAt",
].join(" ");
const ACCOUNT_DASHBOARD_GEM_LIMIT = 8;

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


export function mapGemTender(record) {
  if (!record) return null;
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
    quantity: record.quantity ?? null,
    ministryOrState: record.ministryOrState || null,
    department: record.department || null,
    publishedAt,
    submissionDeadline,
    isHighValue: record.isHighValue ?? null,
    isGlobalTender: record.isGlobalTender ?? null,
    isLimitedTender: record.isLimitedTender ?? null,
    currency: record.currency || null,
    documentUrl: normalizeGemDocumentUrl(record.documentUrl),
    portalUrl: record.portalUrl || null,
    daysToClose: null,
    sourceFetchedAt: formatDate(record.sourceFetchedAt),
    lastFetchedAt: formatDate(record.lastFetchedAt),
    category: null,
    location: null,
    estimatedValue: null,
    description: record.title,
    eligibilityRequirements: [],
    relevanceKeywords: [],
  };
}

export const CATALOGUE_TENDER_PAGE_SIZE = 12;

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
  const staticTenders = getAllTenders();
  const connect = dependencies.connectDB || connectDB;
  const TenderModel = dependencies.TenderModel || Tender;
  let stage = "MongoDB connection";

  try {
    const connectionStartedAt = performance.now();
    await connect();
    logPerformance("Tender catalogue MongoDB connection", connectionStartedAt);

    stage = "GeM tender count query";
    const countStartedAt = performance.now();
    const gemCount = await TenderModel.countDocuments({ source: "GEM" });
    logPerformance("Tender catalogue count", countStartedAt);

    const totalCount = staticTenders.length + gemCount;
    const totalPages = Math.max(
      1,
      Math.ceil(totalCount / CATALOGUE_TENDER_PAGE_SIZE)
    );
    const page = Math.min(requestedPageNumber, totalPages);
    const startIndex = (page - 1) * CATALOGUE_TENDER_PAGE_SIZE;
    const staticPageTenders = staticTenders.slice(
      startIndex,
      startIndex + CATALOGUE_TENDER_PAGE_SIZE
    );
    const gemLimit = CATALOGUE_TENDER_PAGE_SIZE - staticPageTenders.length;
    let gemRecords = [];

    if (gemLimit > 0 && gemCount > 0) {
      const queryStartedAt = performance.now();
      const gemOffset = Math.max(0, startIndex - staticTenders.length);
      stage = "GeM tender page query";
      gemRecords = await TenderModel.find({ source: "GEM" })
        .select(GEM_TENDER_PROJECTION)
        .sort({ submissionDeadline: 1, lastFetchedAt: -1 })
        .skip(gemOffset)
        .limit(gemLimit)
        .lean();
      logPerformance("Tender catalogue page query", queryStartedAt);
    }

    stage = "GeM tender result mapping";
    const tenders = [
      ...staticPageTenders,
      ...gemRecords.map(mapGemTender).filter(Boolean),
    ];
    logPerformance("Tender catalogue data load", startedAt);
    return {
      tenders,
      page,
      totalPages,
      totalCount,
      liveGemCount: gemCount,
      hasPrevious: page > 1,
      hasNext: page < totalPages,
      dataUnavailable: false,
    };
  } catch (error) {
    const failureType =
      stage === "GeM tender result mapping" ? "mapping" : "database";
    console.error(
      failureType === "mapping"
        ? "[GeM catalogue] Live tender result mapping failed."
        : "[GeM catalogue] Live MongoDB retrieval failed.",
      {
        stage,
        ...getErrorMetadata(error),
      }
    );
    logPerformance("Tender catalogue fallback", startedAt);

    return {
      tenders: staticTenders.slice(0, CATALOGUE_TENDER_PAGE_SIZE),
      page: 1,
      totalPages: 1,
      totalCount: staticTenders.length,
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
  const officialTenderId = decodeGemInternalId(id);
  if (!officialTenderId) return undefined;

  try {
    const connect = dependencies.connectDB || connectDB;
    const TenderModel = dependencies.TenderModel || Tender;
    await connect();
    const record = await TenderModel.findOne({
      source: "GEM",
      officialTenderId,
    }).lean();
    return mapGemTender(record);
  } catch {
    return undefined;
  }
}
