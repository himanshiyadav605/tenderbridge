import { NextResponse } from "next/server";
import connectDB from "../../../../lib/db.js";
import Tender from "../../../../models/Tender.js";
import {
  getGemIngestionOutcome,
  isAuthorizedCronRequest,
  syncGemTenders,
} from "../../../../lib/gem-ingestion.js";

export const runtime = "nodejs";
export const maxDuration = 300;

export { isAuthorizedCronRequest };

function getErrorMetadata(error) {
  const metadata = {
    errorName: error instanceof Error ? error.name : "UnknownError",
  };
  if (Number.isSafeInteger(error?.code)) {
    metadata.errorCode = error.code;
  } else if (typeof error?.code === "string" && /^[A-Z0-9_]{1,64}$/.test(error.code)) {
    metadata.errorCode = error.code;
  }
  if (Number.isInteger(error?.status)) {
    metadata.httpStatus = error.status;
  }
  return metadata;
}

export async function GET(request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    console.error("[GeM cron] Missing CRON_SECRET environment variable.");
    return NextResponse.json({ error: "GeM ingestion is not configured." }, { status: 503 });
  }

  if (!isAuthorizedCronRequest(request, cronSecret)) {
    console.warn("[GeM cron] Rejected an unauthorized cron request.");
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!process.env.APIFY_API_TOKEN) {
    console.error("[GeM cron] Missing APIFY_API_TOKEN environment variable.");
    return NextResponse.json({ error: "GeM ingestion is not configured." }, { status: 503 });
  }

  if (!process.env.MONGODB_URI) {
    console.error("[GeM cron] Missing MONGODB_URI environment variable.");
    return NextResponse.json({ error: "GeM ingestion is not configured." }, { status: 503 });
  }

  try {
    await connectDB();
  } catch (error) {
    console.error("[GeM cron] MongoDB connection failed.", getErrorMetadata(error));
    return NextResponse.json(
      { error: "GeM ingestion could not connect to its database." },
      { status: 503 }
    );
  }

  try {
    const summary = await syncGemTenders(Tender, {
      token: process.env.APIFY_API_TOKEN,
    });

    console.info("[GeM cron] Ingestion summary.", summary);
    const outcome = getGemIngestionOutcome(summary);

    if (!outcome.ok) {
      console.error("[GeM cron] Ingestion was incomplete.", {
        normalized: summary.normalized,
        persisted: summary.persisted,
        failed: summary.failed,
        persistenceFailures: summary.persistenceFailures,
        persistenceOutcomeUnknown: summary.persistenceOutcomeUnknown,
        actorErrorRows: summary.actorErrorRows,
      });
    }

    return NextResponse.json(
      {
        ok: outcome.ok,
        partial: outcome.partial,
        source: "GEM",
        ...summary,
        ...(outcome.ok ? {} : { error: outcome.error }),
      },
      { status: outcome.status }
    );
  } catch (error) {
    console.error("[GeM cron] Apify actor request failed.", getErrorMetadata(error));
    return NextResponse.json(
      {
        ok: false,
        error: "GeM ingestion failed.",
      },
      { status: 502 }
    );
  }
}
