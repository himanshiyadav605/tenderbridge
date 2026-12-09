import mongoose from "mongoose";

const tenderSchema = new mongoose.Schema(
  {
    source: {
      type: String,
      enum: ["GEM", "CPPP", "OTHER"],
      required: true,
      index: true,
    },
    recordType: {
      type: String,
      enum: ["real"],
      required: true,
      default: "real",
    },
    officialTenderId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    externalId: {
      type: String,
      trim: true,
      default: null,
      maxlength: 200,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    bidType: {
      type: String,
      trim: true,
      default: null,
      maxlength: 100,
    },
    quantity: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    quantityUnit: {
      type: String,
      trim: true,
      default: null,
      maxlength: 100,
    },
    estimatedValue: {
      type: Number,
      min: 0,
      default: null,
    },
    valueDisclosureStatus: {
      type: String,
      enum: ["not_disclosed", "not_found_in_document", "not_yet_processed"],
      default: null,
    },
    emd: {
      type: Number,
      min: 0,
      default: null,
    },
    category: {
      type: String,
      trim: true,
      default: null,
      maxlength: 300,
    },
    location: {
      type: String,
      trim: true,
      default: null,
      maxlength: 500,
    },
    ministryOrState: {
      type: String,
      trim: true,
      default: null,
      maxlength: 300,
    },
    department: {
      type: String,
      trim: true,
      default: null,
      maxlength: 300,
    },
    publishedAt: {
      type: Date,
      default: null,
    },
    submissionDeadline: {
      type: Date,
      default: null,
    },
    isHighValue: {
      type: Boolean,
      default: null,
    },
    isGlobalTender: {
      type: Boolean,
      default: null,
    },
    isLimitedTender: {
      type: Boolean,
      default: null,
    },
    currency: {
      type: String,
      trim: true,
      default: null,
      maxlength: 20,
    },
    documentUrl: {
      type: String,
      trim: true,
      default: null,
      maxlength: 2000,
    },
    documents: {
      type: [
        new mongoose.Schema(
          {
            type: { type: String, trim: true, default: "other", maxlength: 100 },
            title: { type: String, trim: true, required: true, maxlength: 300 },
            url: { type: String, trim: true, required: true, maxlength: 2000 },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    extractionStatus: {
      type: String,
      enum: [
        "extracted",
        "verified",
        "requires_review",
        "not_disclosed",
        "not_found_in_document",
        "document_inaccessible",
        "extraction_failed",
        "not_yet_processed",
      ],
      default: "not_yet_processed",
    },
    documentStatus: {
      type: String,
      enum: ["available", "inaccessible"],
      default: "available",
    },
    extractionData: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    extractionDocumentUrl: {
      type: String,
      trim: true,
      default: null,
      maxlength: 2000,
    },
    extractionUpdatedAt: {
      type: Date,
      default: null,
    },
    extractionJobStatus: {
      type: String,
      enum: ["pending", "processing", "completed", "failed"],
      default: "pending",
      index: true,
    },
    extractionAttempts: {
      type: Number,
      min: 0,
      default: 0,
    },
    extractionNextAttemptAt: {
      type: Date,
      default: null,
    },
    extractionLeaseUntil: {
      type: Date,
      default: null,
    },
    extractionLeaseId: {
      type: String,
      default: null,
    },
    extractionFingerprint: {
      type: String,
      default: null,
    },
    extractionDocumentUrls: {
      type: [String],
      default: [],
    },
    extractionErrorCode: {
      type: String,
      default: null,
      maxlength: 100,
    },
    extractionNextCheckAt: {
      type: Date,
      default: null,
    },
    portalUrl: {
      type: String,
      trim: true,
      default: null,
      maxlength: 2000,
    },
    daysToClose: {
      type: Number,
      default: null,
    },
    sourceFetchedAt: {
      type: Date,
      default: null,
    },
    firstSeenAt: {
      type: Date,
      required: true,
    },
    lastSeenAt: {
      type: Date,
      required: true,
    },
    lastFetchedAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true }
);

tenderSchema.index(
  { source: 1, officialTenderId: 1 },
  { unique: true, name: "source_official_tender_unique" }
);

export default mongoose.models.Tender || mongoose.model("Tender", tenderSchema);
