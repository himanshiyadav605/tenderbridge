const EXTRACTION_STATUSES = {
  extracted: "Extracted",
  verified: "Verified",
  requires_review: "Requires Review",
  not_disclosed: "Not Disclosed",
  not_found_in_document: "Not Found in Document",
  document_inaccessible: "Document Inaccessible",
  extraction_failed: "Extraction Failed",
  not_yet_processed: "Not Yet Processed",
};

function isPresent(value) {
  if (value === null || value === undefined || value === "") return false;
  return !(Array.isArray(value) && value.length === 0);
}

function getDocumentUrls(tender) {
  const urls = [
    ...(tender?.documentUrl ? [tender.documentUrl] : []),
    ...(Array.isArray(tender?.documents)
      ? tender.documents.map((document) =>
          typeof document === "string" ? document : document?.url
        )
      : []),
  ].filter((url) => typeof url === "string" && url);
  return [...new Set(urls)].sort();
}

export function isTenderExtractionStale(tender) {
  const extractedUrls = Array.isArray(tender?.extractionDocumentUrls)
    ? [...new Set(tender.extractionDocumentUrls)].sort()
    : [];
  if (extractedUrls.length) {
    return JSON.stringify(getDocumentUrls(tender)) !== JSON.stringify(extractedUrls);
  }
  return Boolean(
    tender?.extractionDocumentUrl &&
      tender.documentUrl !== tender.extractionDocumentUrl
  );
}

export function getExtractionStatusLabel(status) {
  if (!status) return null;
  return EXTRACTION_STATUSES[status] || status;
}

export function getTenderFieldInfo(tender, key, fallbackValue) {
  const field = tender?.extractionData?.fields?.[key];
  const value = field && typeof field === "object" && "value" in field
    ? field.value
    : isPresent(fallbackValue)
      ? fallbackValue
      : tender?.extractionData?.[key];
  const explicitStatus =
    field?.verificationStatus === "verified"
      ? "verified"
      : field?.status ||
        tender?.extractionData?.fieldStatuses?.[key] ||
        (key === "estimatedValue" ? tender?.valueDisclosureStatus : null);
  const extractionIsStale = isTenderExtractionStale(tender);
  const status = extractionIsStale
    ? "not_yet_processed"
    : explicitStatus ||
      (isPresent(value)
        ? "extracted"
        : tender?.documentStatus === "inaccessible"
          ? "document_inaccessible"
          : ["document_inaccessible", "extraction_failed", "not_yet_processed"].includes(
                tender?.extractionStatus
              )
            ? tender.extractionStatus
            : "not_yet_processed");

  return {
    value: extractionIsStale ? null : value,
    status: getExtractionStatusLabel(status),
    sourceDocument: field?.sourceDocument || null,
    pageNumber: field?.pageNumber ?? null,
    verificationStatus: field?.verificationStatus || null,
  };
}

export function getTenderFieldMissingLabel(tender, key) {
  const { status } = getTenderFieldInfo(tender, key);
  if (status === "Not Yet Processed") return "Not extracted";
  if (status === "Not Disclosed") return "Not disclosed";
  if (status === "Document Inaccessible") return "Document inaccessible";
  return status;
}

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const NAIVE_DATE_TIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$/;

export function parseTenderDate(value, { endOfDay = false } = {}) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value !== "string") return null;

  const trimmed = value.trim();
  if (!trimmed) return null;

  if (DATE_ONLY_PATTERN.test(trimmed)) {
    const suffix = endOfDay ? "T23:59:59.999+05:30" : "T00:00:00.000+05:30";
    const parsed = new Date(`${trimmed}${suffix}`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  if (NAIVE_DATE_TIME_PATTERN.test(trimmed)) {
    const parsed = new Date(`${trimmed}+05:30`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function getTenderLifecycle(tender, now = new Date()) {
  const currentNow = now instanceof Date ? now : new Date(now);
  const deadline = parseTenderDate(tender?.submissionDeadline, { endOfDay: true });
  if (deadline && deadline < currentNow) {
    return "Expired";
  }

  const publishedAt = tender?.publishedAt || tender?.publicationDate;
  const publication = parseTenderDate(publishedAt, { endOfDay: false });
  if (publication && publication > currentNow) {
    return "Upcoming";
  }

  if (deadline) return "Open";
  return "Unknown";
}

export function getTenderDocuments(tender) {
  const documents = Array.isArray(tender?.documents) ? tender.documents : [];
  const extractedDocuments = Array.isArray(tender?.extractionData?.documents)
    ? tender.extractionData.documents
    : [];
  const legacyUrls = [
    ...(Array.isArray(tender?.documentUrls) ? tender.documentUrls : []),
    ...(tender?.documentUrl ? [{ title: "Tender PDF", url: tender.documentUrl }] : []),
  ];

  return [
    ...documents,
    ...extractedDocuments,
    ...legacyUrls.map((document) =>
      typeof document === "string"
        ? { title: "Original Tender Document", url: document }
        : document
    ),
  ].filter(
    (document, index, all) =>
      typeof document?.url === "string" &&
      /^https?:\/\//i.test(document.url) &&
      all.findIndex((candidate) => candidate?.url === document.url) === index
  );
}

export function formatTenderInformationValue(value) {
  if (!isPresent(value)) return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    return `₹${value.toLocaleString("en-IN")}`;
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    return value.map(formatTenderInformationValue).filter(Boolean).join(", ");
  }
  if (typeof value === "object") {
    return value.description || value.requirement || value.name || null;
  }
  return String(value);
}
