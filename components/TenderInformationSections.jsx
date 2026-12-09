import {
  formatTenderInformationValue,
  getExtractionStatusLabel,
  getTenderDocuments,
  getTenderFieldInfo,
  getTenderFieldMissingLabel,
} from "../lib/tender-information";

function Field({ tender, fieldKey, label, value }) {
  const info = getTenderFieldInfo(tender, fieldKey, value);
  const formattedValue =
    fieldKey === "quantity" && typeof info.value === "number"
      ? info.value.toLocaleString("en-IN")
      : formatTenderInformationValue(info.value);

  return (
    <div className="min-w-0 rounded-lg border border-gray-100 bg-gray-50/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <dt className="text-xs font-medium text-gray-600">{label}</dt>
        <span className="rounded-full border border-gray-200 bg-white px-2 py-0.5 text-[10px] font-medium text-gray-600">
          {info.status}
        </span>
      </div>
      <dd className="mt-1 break-words text-sm font-semibold text-gray-900">
        {formattedValue || getTenderFieldMissingLabel(tender, fieldKey)}
      </dd>
      {info.sourceDocument || info.pageNumber ? (
        <p className="mt-1 text-[11px] text-gray-500">
          Source: {info.sourceDocument || "Tender document"}
          {info.pageNumber ? ` · Page ${info.pageNumber}` : ""}
        </p>
      ) : null}
    </div>
  );
}

function TenderSection({ title, children }) {
  return (
    <section className="mt-7 border-t border-gray-100 pt-5">
      <h2 className="text-lg font-bold text-gray-900">{title}</h2>
      {children}
    </section>
  );
}

function RequirementsList({ items, emptyStatus, getText }) {
  if (!items.length) {
    return <p className="mt-3 text-sm text-gray-600">{emptyStatus}</p>;
  }

  return (
    <ul className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
      {items.map((item, index) => (
        <li
          key={`${item?.criterion || item?.name || "requirement"}-${index}`}
          className="min-w-0 rounded-lg border border-gray-200 bg-white p-3"
        >
          <p className="break-words text-sm font-medium text-gray-900">
            {getText(item)}
          </p>
          {item?.sourceDocument || item?.pageNumber ? (
            <p className="mt-1 text-[11px] text-gray-500">
              Source: {item.sourceDocument || "Tender document"}
              {item.pageNumber ? ` · Page ${item.pageNumber}` : ""}
            </p>
          ) : null}
          {item?.status || item?.verificationStatus ? (
            <p className="mt-1 text-[11px] text-gray-500">
              {getExtractionStatusLabel(
                item.verificationStatus === "needs_verification"
                  ? "requires_review"
                  : item.status || item.verificationStatus
              )}
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export default function TenderInformationSections({ tender }) {
  const extracted = tender.extractionData || {};
  const requirements = [
    ...(Array.isArray(tender.eligibilityRequirements)
      ? tender.eligibilityRequirements
      : []),
    ...(Array.isArray(extracted.turnoverRequirements)
      ? extracted.turnoverRequirements
      : []),
    ...(Array.isArray(extracted.experienceRequirements)
      ? extracted.experienceRequirements
      : []),
  ];
  const documentsRequired = Array.isArray(tender.requiredSubmissionDocuments)
    ? tender.requiredSubmissionDocuments
    : [];
  const specifications = extracted.technicalSpecifications || [];
  const quantityBreakdown = extracted.quantityBreakdown || extracted.items || [];
  const deliveryConditions = extracted.deliveryConditions || [];
  const documents = getTenderDocuments(tender);
  return (
    <div className="mt-7">
      <TenderSection title="Tender Overview">
        <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <Field tender={tender} fieldKey="buyer" label="Buyer / Department" value={tender.department || tender.ministryOrState} />
          <Field tender={tender} fieldKey="source" label="Tender Source" value={tender.source} />
          <Field tender={tender} fieldKey="tenderId" label="Tender ID" value={tender.officialTenderId || tender.tenderId || tender.referenceNo || tender.id} />
          <Field tender={tender} fieldKey="category" label="Product / Service Category" value={tender.category} />
          <Field tender={tender} fieldKey="location" label="Tender Location" value={tender.location} />
          <Field tender={tender} fieldKey="submissionDeadline" label="Submission Deadline" value={tender.submissionDeadline} />
        </dl>
      </TenderSection>

      <TenderSection title="Financial Information">
        <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Field
            tender={tender}
            fieldKey="estimatedValue"
            label="Estimated Tender Value"
            value={tender.estimatedValue}
          />
          <Field tender={tender} fieldKey="emd" label="EMD" value={tender.emd} />
          <Field
            tender={tender}
            fieldKey="tenderFee"
            label="Tender Fee"
            value={extracted.tenderFee}
          />
          <Field tender={tender} fieldKey="currency" label="Currency" value={tender.currency} />
          <Field tender={tender} fieldKey="contractDuration" label="Contract Duration" value={tender.contractDuration} />
        </dl>
      </TenderSection>

      <TenderSection title="Product and Service Details">
        <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Field tender={tender} fieldKey="bidType" label="Bid Type" value={tender.bidType || tender.contractType} />
          <Field tender={tender} fieldKey="description" label="Scope / Description" value={tender.description} />
        </dl>
      </TenderSection>

      <TenderSection title="Quantity and Item-wise Breakdown">
        <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Field tender={tender} fieldKey="quantity" label="Quantity" value={tender.quantity} />
          <Field tender={tender} fieldKey="quantityUnit" label="Unit" value={tender.quantityUnit} />
        </dl>
        <RequirementsList
          items={quantityBreakdown}
          emptyStatus={getTenderFieldInfo(tender, "quantityBreakdown").status}
          getText={(item) =>
            [item?.itemName || item?.name || item?.description, item?.quantity, item?.unit]
              .filter((part) => part !== null && part !== undefined && part !== "")
              .join(" · ")
          }
        />
      </TenderSection>

      <TenderSection title="Technical Specifications">
        <RequirementsList
          items={Array.isArray(specifications) ? specifications : [specifications]}
          emptyStatus={getTenderFieldInfo(tender, "technicalSpecifications").status}
          getText={(item) =>
            typeof item === "string"
              ? item
              : item?.specification || item?.description || item?.name || ""
          }
        />
      </TenderSection>

      <TenderSection title="Eligibility and Qualification Requirements">
        {tender.eligibilitySummary ? (
          <p className="mt-3 break-words text-sm leading-6 text-gray-700">
            {tender.eligibilitySummary}
          </p>
        ) : null}
        <RequirementsList
          items={requirements}
          emptyStatus={getTenderFieldInfo(tender, "eligibilityRequirements").status}
          getText={(item) =>
            item?.requirement || item?.criterion || item?.value || ""
          }
        />
      </TenderSection>

      <TenderSection title="Delivery and Execution Conditions">
        <RequirementsList
          items={Array.isArray(deliveryConditions) ? deliveryConditions : [deliveryConditions]}
          emptyStatus={getTenderFieldInfo(tender, "deliveryConditions").status}
          getText={(item) =>
            typeof item === "string"
              ? item
              : item?.condition || item?.description || item?.requirement || ""
          }
        />
      </TenderSection>

      <TenderSection title="Documents Required">
        <RequirementsList
          items={documentsRequired}
          emptyStatus={getTenderFieldInfo(tender, "requiredSubmissionDocuments").status}
          getText={(item) =>
            [item?.documentName || item?.name, item?.description]
              .filter(Boolean)
              .join(" — ")
          }
        />
      </TenderSection>

      <TenderSection title="Original Tender Documents">
        {documents.length ? (
          <ul className="mt-3 flex flex-wrap gap-2">
            {documents.map((document, index) => (
              <li key={`${document.url}-${index}`}>
                <a
                  href={document.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex rounded-md border border-brand-border bg-brand-background px-3 py-2 text-sm font-semibold text-brand-navy hover:bg-white"
                >
                  {document.title || document.type || "Original document"} ↗
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-gray-600">
            {tender.documentStatus === "inaccessible"
              ? "Document Inaccessible"
              : getTenderFieldInfo(tender, "documents").status}
          </p>
        )}
        <p className="mt-3 text-xs text-gray-500">
          These links open the available original tender files; no generated summary is substituted.
        </p>
      </TenderSection>
    </div>
  );
}
