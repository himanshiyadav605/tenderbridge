import Link from "next/link";
import { getCatalogueTenderPage } from "../../lib/tender-data";
import { evaluateTenderProfileAssessment } from "../../lib/tender-matching";
import { getCurrentUser } from "../../lib/current-user";
import connectDB from "../../lib/db";
import MsmeProfile from "../../models/MsmeProfile";
import { adaptProfileForMatching } from "../../lib/profile-to-matching";
import {
  formatTenderInformationValue,
  getTenderFieldInfo,
  getTenderLifecycle,
} from "../../lib/tender-information";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function formatDateParts(year, month, day) {
  const monthIndex = Number(month) - 1;
  const monthName = MONTHS[monthIndex];
  if (!monthName) return null;
  return `${Number(day)} ${monthName} ${year}`;
}

function formatTenderDate(value) {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return `${formatDateParts(
      value.getUTCFullYear(),
      value.getUTCMonth() + 1,
      value.getUTCDate()
    )} ${String(value.getUTCHours()).padStart(2, "0")}:${String(
      value.getUTCMinutes()
    ).padStart(2, "0")} UTC`;
  }
  if (typeof value !== "string") return String(value);
  const trimmed = value.trim();
  if (!trimmed) return null;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) {
    return formatDateParts(dateOnly[1], dateOnly[2], dateOnly[3]) ?? trimmed;
  }
  const naiveDateTime =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(
      trimmed
    );
  if (naiveDateTime) {
    const dateLabel = formatDateParts(
      naiveDateTime[1],
      naiveDateTime[2],
      naiveDateTime[3]
    );
    if (!dateLabel) return trimmed;
    return `${dateLabel}, ${naiveDateTime[4]}:${naiveDateTime[5]}`;
  }
  const zonedDateTime = new Date(trimmed);
  if (!Number.isNaN(zonedDateTime.getTime())) {
    const parts = new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Kolkata",
    }).formatToParts(zonedDateTime);
    const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    if (byType.day && byType.month && byType.year && byType.hour && byType.minute) {
      return `${byType.day} ${byType.month} ${byType.year}, ${byType.hour}:${byType.minute} IST`;
    }
  }
  return trimmed;
}

function formatTenderValue(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return `₹${value.toLocaleString("en-IN")}`;
  }
  return formatTenderInformationValue(value);
}

function getSourceLabel(source) {
  if (source === "GEM") return "GeM";
  if (typeof source === "string" && source.trim()) return source.trim();
  return "Demo";
}

function lifecycleClassName(lifecycle) {
  if (lifecycle === "Expired") {
    return "border-gray-200 bg-gray-100 text-gray-600";
  }
  if (lifecycle === "Upcoming") {
    return "border-sky-200 bg-sky-50 text-sky-800";
  }
  if (lifecycle === "Open") {
    return "border-emerald-200 bg-emerald-50 text-emerald-800";
  }
  return "border-gray-200 bg-gray-50 text-gray-600";
}

function matchBadgeClassName(label) {
  if (label === "Profile Match – High") {
    return "border-emerald-200 bg-emerald-50 text-emerald-800";
  }
  if (label === "Profile Match – Partial") {
    return "border-sky-200 bg-sky-50 text-sky-800";
  }
  if (label === "Profile Match – Low") {
    return "border-amber-200 bg-amber-50 text-amber-900";
  }
  if (label === "Not Matched") {
    return "border-red-200 bg-red-50 text-red-800";
  }
  return "border-gray-200 bg-gray-100 text-gray-700";
}

function TenderCard({
  tender,
  isSignedIn,
  hasProfile,
  assessment,
}) {
  const sourceLabel = getSourceLabel(tender.source);
  const lifecycle = getTenderLifecycle(tender);
  const issuingOrg = tender.department || tender.ministryOrState || "Not available";
  const tenderIdValue =
    tender.officialTenderId || tender.tenderId || tender.referenceNo || tender.id;

  const estimatedValueText =
    tender.estimatedValue !== null &&
    tender.estimatedValue !== undefined &&
    tender.estimatedValue !== ""
      ? formatTenderValue(tender.estimatedValue)
      : "Not available";

  const quantityParts = [
    typeof tender.quantity === "number"
      ? tender.quantity.toLocaleString("en-IN")
      : tender.quantity,
    tender.quantityUnit,
  ].filter((part) => part !== null && part !== undefined && part !== "");
  const quantityText = quantityParts.length ? quantityParts.join(" ") : "Not available";

  const deadlineText = tender.submissionDeadline
    ? formatTenderDate(tender.submissionDeadline) || "Not available"
    : "Not available";

  const locationText = tender.location || "Not available";

  const emdText =
    tender.emd !== null && tender.emd !== undefined && tender.emd !== ""
      ? formatTenderValue(tender.emd)
      : "Not available";

  const categoryText = tender.category || "Not available";

  const requirements = Array.isArray(tender.eligibilityRequirements)
    ? tender.eligibilityRequirements
    : [];
  const extractionInfo = getTenderFieldInfo(
    tender,
    "eligibilityRequirements",
    requirements
  );
  const extractionText =
    requirements.length > 0 ||
    extractionInfo.status === "Document Inaccessible" ||
    extractionInfo.status === "Extraction Failed"
      ? extractionInfo.status
      : "Not available";

  const metadataFields = [
    ["Source / Tender ID", tenderIdValue ? `${sourceLabel} · ${tenderIdValue}` : "Not available"],
    ["Estimated Value", estimatedValueText],
    ["Quantity / Unit", quantityText],
    ["Submission Deadline", deadlineText],
    ["Location", locationText],
    ["EMD", emdText],
    ["Category", categoryText],
    ["Eligibility Extraction", extractionText],
  ];

  return (
    <article className="flex h-full min-w-0 flex-col justify-between rounded-lg border border-gray-200 bg-white p-5 shadow-xs transition-shadow hover:shadow-md">
      <div className="flex min-w-0 flex-1 flex-col break-words">
        {/* Card Header: Source badge + Tender status */}
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center rounded-full border border-brand-border bg-brand-background px-2.5 py-0.5 text-xs font-semibold text-brand-navy">
            {sourceLabel}
          </span>
          <span
            className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${lifecycleClassName(
              lifecycle
            )}`}
          >
            {lifecycle}
          </span>
        </div>

        {/* Full-width Tender Title */}
        <h2
          className="mt-3 min-h-[4.125rem] text-base font-bold leading-snug text-gray-900"
          title={tender.title}
        >
          <Link
            href={`/tenders/${tender.id}`}
            prefetch={false}
            className="line-clamp-3 hover:text-brand-accent-text hover:underline"
          >
            {tender.title}
          </Link>
        </h2>

        {/* Issuing Organisation / Department */}
        <p
          className="mt-1.5 line-clamp-2 min-h-[2.5rem] text-sm font-medium text-gray-600"
          title={issuingOrg}
        >
          {issuingOrg}
        </p>

        {/* Identical 2-column Metadata Grid (8 fixed fields) */}
        <dl className="mt-4 grid grid-cols-2 gap-2 text-xs text-gray-800">
          {metadataFields.map(([label, value]) => (
            <div key={label} className="min-w-0 rounded bg-gray-50 p-2">
              <dt className="text-[11px] text-gray-500">{label}</dt>
              <dd className="font-semibold">{value}</dd>
            </div>
          ))}
        </dl>

        {/* Compact Profile Match Indicator */}
        <div className="mt-4 flex items-center justify-between gap-2 rounded border border-gray-200 bg-gray-50 px-3 py-2 text-xs">
          <span className="font-medium text-gray-700">Profile Match:</span>
          {hasProfile && assessment ? (
            <span
              className={`shrink-0 rounded-full border px-2.5 py-0.5 font-semibold ${matchBadgeClassName(
                assessment.cardLabel
              )}`}
            >
              {assessment.cardLabel}
            </span>
          ) : isSignedIn ? (
            <Link
              href="/account/profile"
              prefetch={false}
              className="shrink-0 rounded-full border border-gray-200 bg-white px-2.5 py-0.5 font-semibold text-brand-navy hover:underline"
            >
              Profile Setup Required
            </Link>
          ) : (
            <span className="shrink-0 rounded-full border border-gray-200 bg-white px-2.5 py-0.5 font-semibold text-gray-600">
              Sign in to Match
            </span>
          )}
        </div>
      </div>

      {/* Consistent Bottom Details Action */}
      <div className="mt-4 border-t border-gray-100 pt-3">
        <Link
          href={`/tenders/${tender.id}`}
          prefetch={false}
          className="block w-full rounded-md bg-brand-navy py-2.5 text-center text-sm font-medium text-white transition-colors hover:bg-brand-navy-hover"
        >
          View Details &rarr;
        </Link>
      </div>
    </article>
  );
}

function parsePageNumber(value) {
  const rawPage = Array.isArray(value) ? value[0] : value;
  if (typeof rawPage !== "string" || !/^\d+$/.test(rawPage)) return 1;

  const page = Number(rawPage);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

export const metadata = {
  title: "Browse Tenders | TenderBridge",
  description: "Explore government tender opportunities and view detailed requirements for MSMEs.",
};

export const dynamic = "force-dynamic";

async function loadAuthenticatedProfile() {
  const auth = await getCurrentUser();
  const isSignedIn = Boolean(auth && auth.user);
  if (!isSignedIn) {
    return { isSignedIn: false, userProfile: null };
  }

  let userProfile = null;
  try {
    await connectDB();
    userProfile = await MsmeProfile.findOne({ userId: auth.user.id }).lean();
  } catch (err) {
    console.error(
      "Failed to load user profile on tenders catalogue:",
      err instanceof Error ? err.name : "UnknownError"
    );
  }

  return { isSignedIn: true, userProfile };
}

export default async function TendersPage({ searchParams }) {
  const pageParams = await searchParams;
  const requestedPage = parsePageNumber(pageParams?.page);
  const [cataloguePage, { isSignedIn, userProfile }] = await Promise.all([
    getCatalogueTenderPage(requestedPage),
    loadAuthenticatedProfile(),
  ]);
  const tenders = cataloguePage.tenders;

  const adaptedProfile = userProfile ? adaptProfileForMatching(userProfile) : null;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <div className="mb-6 border-b border-gray-100 pb-6">
        <p className="text-sm font-semibold uppercase tracking-widest text-brand-navy">
          Opportunities Catalogue
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-gray-900 sm:text-4xl">
          Browse Government Tenders
        </h1>
        <p className="mt-2 max-w-3xl text-base text-gray-600">
          Explore active tender opportunities matching various business sectors. Click any tender to inspect detailed eligibility requirements. Each card identifies a fictional sample or a CPPP-structured record.
        </p>
        <p className="mt-3 max-w-3xl rounded-md border border-brand-border bg-brand-background px-3 py-2 text-xs text-brand-navy">
          Live GeM records are periodically refreshed, with coverage limited to the most recent 100 results configured for the actor.
        </p>
      </div>

      {cataloguePage.dataUnavailable ? (
        <div
          role="alert"
          className="mb-6 flex flex-col justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 sm:flex-row sm:items-center"
        >
          <p>
            {cataloguePage.dataUnavailableReason === "mapping"
              ? "Live GeM records could not be processed. Showing the available sample tenders."
              : "Live GeM records could not be loaded from MongoDB. Showing the available sample tenders."}
          </p>
          <Link
            href="/tenders"
            prefetch={false}
            className="inline-flex shrink-0 items-center rounded-md border border-amber-700 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            Retry
          </Link>
        </div>
      ) : null}
      {!cataloguePage.dataUnavailable && cataloguePage.liveGemCount === 0 ? (
        <p
          role="status"
          className="mb-6 rounded-lg border border-brand-border bg-brand-background p-4 text-sm text-brand-navy"
        >
          No live GeM tender records are currently stored. Showing the available sample and CPPP records.
        </p>
      ) : null}

      {/* Authenticated State Banners */}
      {isSignedIn ? (
        userProfile ? (
          <div className="mb-6 rounded-lg border border-brand-border bg-brand-background p-4 text-sm text-brand-text">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-green-600" />
                  <p className="font-semibold text-brand-navy">Personalized Tender Matching Active</p>
                </div>
                <p className="mt-0.5 text-xs text-brand-muted">
                  Eligibility evaluated against stored profile for <span className="font-semibold">{userProfile.legalName}</span>.
                </p>
              </div>
              <Link
                href="/account/profile"
                className="inline-flex shrink-0 items-center rounded-md border border-brand-navy bg-white px-3 py-1.5 text-xs font-semibold text-brand-navy hover:bg-brand-background"
              >
                Edit Profile
              </Link>
            </div>
          </div>
        ) : (
          <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <p className="font-semibold">Personalized Matching Available</p>
                <p className="text-xs text-amber-800">
                  Create your MSME company profile to see personalized tender eligibility across all opportunities.
                </p>
              </div>
              <Link
                href="/account/profile"
                className="inline-flex shrink-0 items-center rounded-md bg-brand-navy px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-navy-hover"
              >
                Create Profile &rarr;
              </Link>
            </div>
          </div>
        )
      ) : null}

      <div className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-2 lg:grid-cols-3">
        {tenders.length === 0 ? (
          <p className="rounded-lg border border-gray-200 bg-white p-5 text-sm text-gray-600">
            No tenders are available right now.
          </p>
        ) : null}
        {tenders.map((tender) => {
          const assessment = adaptedProfile
            ? evaluateTenderProfileAssessment(tender, adaptedProfile)
            : null;

          return (
            <TenderCard
              key={tender.id}
              tender={tender}
              isSignedIn={isSignedIn}
              hasProfile={Boolean(adaptedProfile)}
              assessment={assessment}
            />
          );
        })}
      </div>

      {cataloguePage.totalPages > 1 ? (
        <nav
          aria-label="Tender results pages"
          className="mt-8 flex items-center justify-between gap-4 border-t border-gray-100 pt-4"
        >
          {cataloguePage.hasPrevious ? (
            <Link
              href={`/tenders?page=${cataloguePage.page - 1}`}
              prefetch={false}
              className="rounded-md border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-brand-navy hover:bg-brand-background"
            >
              &larr; Previous
            </Link>
          ) : (
            <span
              aria-disabled="true"
              className="rounded-md border border-gray-100 bg-gray-50 px-3 py-2 text-sm font-medium text-gray-400"
            >
              &larr; Previous
            </span>
          )}
          <span aria-current="page" className="text-sm text-gray-600">
            Page {cataloguePage.page} of {cataloguePage.totalPages}
          </span>
          {cataloguePage.hasNext ? (
            <Link
              href={`/tenders?page=${cataloguePage.page + 1}`}
              prefetch={false}
              className="rounded-md border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-brand-navy hover:bg-brand-background"
            >
              Next &rarr;
            </Link>
          ) : (
            <span
              aria-disabled="true"
              className="rounded-md border border-gray-100 bg-gray-50 px-3 py-2 text-sm font-medium text-gray-400"
            >
              Next &rarr;
            </span>
          )}
        </nav>
      ) : null}
    </div>
  );
}
