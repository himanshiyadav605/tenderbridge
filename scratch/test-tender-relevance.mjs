import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEMO_TENDERS, getTenderById } from "../data/tenders.js";
import { DEMO_MSME_PROFILE } from "../data/msme-profile.js";
import { adaptProfileForMatching } from "../lib/profile-to-matching.js";
import {
  evaluateTenderMatch,
  evaluateTenderProfileAssessment,
  evaluateTenderRelevance,
} from "../lib/tender-matching.js";

describe("industry-independent tender relevance", () => {
  it("matches a software company to the software development tender", () => {
    const result = evaluateTenderRelevance(getTenderById("tnd-002"), {
      industry: "Software Development",
      businessDescription:
        "We build responsive web applications and maintain public-facing software portals.",
    });

    assert.equal(result.classification, "Relevant");
    assert.ok(result.matchingTerms.length > 0);
  });

  it("matches an agricultural supplier to the agricultural equipment tender", () => {
    const result = evaluateTenderRelevance(getTenderById("tnd-006"), {
      industry: "Agricultural Equipment Supply",
      businessDescription:
        "Supply and calibration of soil testing kits, handheld analyzers, and scientific sensors.",
    });

    assert.equal(result.classification, "Relevant");
    assert.match(result.explanation, /soil|agricultural|testing|analy|equipment/i);
  });

  it("matches a construction company to the construction tender", () => {
    const result = evaluateTenderRelevance(getTenderById("tnd-007"), {
      industry: "Civil Construction",
      businessDescription:
        "Building construction and road, water supply, sanitary, and electrical maintenance.",
      completedWorks: [
        {
          workTitle: "High-altitude road and building maintenance",
          workDescription: "Civil maintenance work carried out under CPWD DSR.",
        },
      ],
    });

    assert.equal(result.classification, "Relevant");
  });

  it("supports a company from a custom industry not predefined in the application", () => {
    const customTender = {
      id: "custom-3d",
      title: "Additive Manufacturing Prototype Development",
      category: "Advanced Manufacturing",
      description: "Rapid prototyping and production using 3D printing processes.",
      relevanceKeywords: ["additive manufacturing", "3d printing", "rapid prototyping"],
    };

    const result = evaluateTenderRelevance(customTender, {
      industry: "Additive Manufacturing and 3D Printing",
      businessDescription:
        "Custom rapid prototyping and low-volume manufacturing using additive processes.",
    });

    assert.equal(result.classification, "Relevant");
    assert.ok(result.matchingTerms.length > 0);
  });

  it("does not give an unrelated company a false relevant match", () => {
    const result = evaluateTenderRelevance(getTenderById("tnd-002"), {
      industry: "Fashion Retail",
      businessDescription:
        "Retail sale of apparel, footwear, and accessories through physical stores.",
    });

    assert.equal(result.classification, "Not Relevant");
  });

  it("returns Insufficient Information when profile activity is missing", () => {
    const result = evaluateTenderRelevance(getTenderById("tnd-002"), {
      industry: "",
      businessDescription: "",
      completedWorks: [],
      ongoingWorks: [],
    });

    assert.equal(result.classification, "Insufficient Information");
  });

  it("leaves existing TND-007 eligibility results unchanged", () => {
    const tender = DEMO_TENDERS.find((item) => item.id === "tnd-007");
    const result = evaluateTenderMatch(tender, DEMO_MSME_PROFILE);

    assert.equal(result.tenderId, "tnd-007");
    assert.equal(result.overallStatus, "Needs Verification");
    assert.equal(result.criteriaResults.length, 5);
  });
});

describe("five-dimension tender profile matching", () => {
  it("preserves businessDescription and ongoingWorks in adaptProfileForMatching", () => {
    const adapted = adaptProfileForMatching({
      legalName: "Solaris Power MSME",
      msmeCategory: "Small",
      industry: "Renewable Energy",
      businessDescription: "Supply and mounting of rooftop solar photovoltaic systems.",
      city: "Jaipur",
      state: "Rajasthan",
      ongoingWorks: [
        {
          workTitle: "Grid-connected solar rooftop installation",
          department: "PWD",
          remainingValue: 400000,
        },
      ],
    });

    assert.equal(
      adapted.businessDescription,
      "Supply and mounting of rooftop solar photovoltaic systems."
    );
    assert.equal(adapted.ongoingWorks.length, 1);
    assert.equal(
      evaluateTenderRelevance(getTenderById("tnd-001"), adapted).classification,
      "Relevant"
    );
  });

  it("handles missing business descriptions and unextracted GeM criteria as Match Incomplete", () => {
    const gemUnextracted = {
      id: "gem-test-unextracted",
      source: "GEM",
      title: "Procurement of Medical Ventilators",
      description: "Procurement of Medical Ventilators",
      extractionStatus: "not_yet_processed",
    };

    const emptyProfileResult = evaluateTenderProfileAssessment(getTenderById("tnd-001"), {
      industry: "",
      businessDescription: "",
      completedWorks: [],
      ongoingWorks: [],
      location: { city: "", state: "" },
    });
    assert.equal(emptyProfileResult.overallStatus, "Match Incomplete");
    assert.equal(emptyProfileResult.cardLabel, "Match Incomplete");
    assert.equal(
      emptyProfileResult.dimensions.industryRelevance.classification,
      "Insufficient Information"
    );

    const gemResult = evaluateTenderProfileAssessment(gemUnextracted, {
      industry: "Medical Ventilators Supply",
      businessDescription: "Medical ventilators and hospital ICU equipment.",
      location: { city: "Pune", state: "Maharashtra" },
    });
    assert.equal(gemResult.overallStatus, "Match Incomplete");
    assert.equal(
      gemResult.dimensions.eligibilityCompliance.status,
      "Information unavailable"
    );
    assert.equal(
      gemResult.dimensions.technicalCapability.displayLabel,
      "Technical matching unavailable"
    );
  });

  it("distinguishes verified vs self-declared turnover and evaluates above/below thresholds", () => {
    const extractedTender = {
      id: "extracted-turnover-only",
      title: "Solar Photovoltaic Street Lighting Supply",
      description: "Installation of solar photovoltaic systems and street lighting.",
      location: "Jaipur, Rajasthan",
      extractionData: {
        fields: {
          turnoverRequirements: {
            value: [
              {
                value: "Minimum average annual turnover of ₹10 Lakh over last 3 financial years.",
                requirement: "Minimum average annual turnover of ₹10 Lakh over last 3 financial years.",
              },
            ],
            status: "extracted",
          },
          estimatedValue: { value: null, status: "not_disclosed" },
        },
      },
    };

    const baseProfile = {
      industry: "Solar Photovoltaic",
      businessDescription: "Solar photovoltaic rooftop and street lighting systems.",
      location: { city: "Mumbai", state: "Maharashtra" },
    };

    // Self-declared turnover >= threshold stays manual verification & Partial Profile Match
    const selfDeclared = evaluateTenderProfileAssessment(extractedTender, {
      ...baseProfile,
      financialRecords: [
        { financialYear: "2023-2024", annualTurnover: 1500000, verificationStatus: "self_declared" },
        { financialYear: "2024-2025", annualTurnover: 1500000, verificationStatus: "self_declared" },
        { financialYear: "2025-2026", annualTurnover: 1500000, verificationStatus: "self_declared" },
      ],
    });
    assert.equal(selfDeclared.dimensions.financialSuitability.eligibilityStatus, "Requires manual verification");
    assert.equal(selfDeclared.dimensions.financialSuitability.metadata.estimatedTenderValue, "Not disclosed");
    assert.equal(selfDeclared.dimensions.financialSuitability.metadata.actualQuotedPrice, "Not available");
    assert.equal(selfDeclared.dimensions.financialSuitability.metadata.awardedContractValue, "Not available");
    assert.equal(selfDeclared.overallStatus, "Partial Profile Match");

    // Verified turnover >= threshold passes financial eligibility without being failed by missing metadata
    const verifiedPass = evaluateTenderProfileAssessment(extractedTender, {
      ...baseProfile,
      financialRecords: [
        { financialYear: "2023-2024", annualTurnover: 1500000, verificationStatus: "verified", statutoryAuditorCertified: true, udin: "24011223BKAABB1122" },
        { financialYear: "2024-2025", annualTurnover: 1600000, verificationStatus: "verified", statutoryAuditorCertified: true, udin: "24011223BKAABB1122" },
        { financialYear: "2025-2026", annualTurnover: 1700000, verificationStatus: "verified", statutoryAuditorCertified: true, udin: "24011223BKAABB1122" },
      ],
    });
    assert.equal(verifiedPass.dimensions.financialSuitability.eligibilityStatus, "Meets requirement");
    // Technical specs still unextracted -> never promotes to Strong Profile Match
    assert.equal(verifiedPass.dimensions.technicalCapability.status, "Information unavailable");
    assert.equal(verifiedPass.overallStatus, "Partial Profile Match");

    // Verified turnover below threshold clearly fails and produces Not Matched
    const verifiedFail = evaluateTenderProfileAssessment(extractedTender, {
      ...baseProfile,
      financialRecords: [
        { financialYear: "2023-2024", annualTurnover: 600000, verificationStatus: "verified", statutoryAuditorCertified: true, udin: "24011223BKAABB1122" },
        { financialYear: "2024-2025", annualTurnover: 600000, verificationStatus: "verified", statutoryAuditorCertified: true, udin: "24011223BKAABB1122" },
        { financialYear: "2025-2026", annualTurnover: 600000, verificationStatus: "verified", statutoryAuditorCertified: true, udin: "24011223BKAABB1122" },
      ],
    });
    assert.equal(verifiedFail.dimensions.financialSuitability.eligibilityStatus, "Does not meet requirement");
    assert.equal(verifiedFail.overallStatus, "Not Matched");
  });

  it("keeps technical capability unverified from keyword overlap and distinguishes Not Applicable vs Information unavailable", () => {
    const withTechSpecs = {
      id: "tech-specs-tender",
      title: "Solar Photovoltaic Inverters",
      description: "Supply of grid-tie solar inverters.",
      location: "Pan-India supply",
      extractionData: {
        fields: {
          technicalSpecifications: {
            value: [{ specification: "3-phase solar inverter MPPT efficiency >= 98% with IP65 enclosure" }],
            status: "extracted",
          },
        },
      },
    };

    const resultWithSpecs = evaluateTenderProfileAssessment(withTechSpecs, {
      industry: "Solar Photovoltaic",
      businessDescription: "Solar inverter MPPT IP65 enclosure systems.",
      completedWorks: [{ workTitle: "Solar inverter supply" }],
      location: { city: "Ahmedabad", state: "Gujarat" },
    });

    assert.equal(resultWithSpecs.dimensions.technicalCapability.status, "Requires manual verification");
    assert.equal(resultWithSpecs.dimensions.locationSuitability.status, "Not Applicable");
    // Keyword overlap with technical specs must NEVER yield Strong Profile Match
    assert.notEqual(resultWithSpecs.overallStatus, "Strong Profile Match");
    assert.equal(resultWithSpecs.overallStatus, "Partial Profile Match");

    const explicitNotApplicableTech = {
      id: "na-tech-tender",
      title: "Facility Maintenance Support",
      description: "Facility maintenance and janitorial housekeeping.",
      location: "Pan-India service",
      technicalSpecificationsApplicable: false,
      extractionData: {
        fields: {
          turnoverRequirements: {
            value: [{ value: "Minimum average annual turnover of ₹5 Lakh over last 2 financial years." }],
            status: "extracted",
          },
        },
      },
    };

    const strongNaResult = evaluateTenderProfileAssessment(explicitNotApplicableTech, {
      industry: "Facility Maintenance",
      businessDescription: "Facility maintenance, janitorial, and housekeeping support.",
      location: { city: "Jaipur", state: "Rajasthan" },
      financialRecords: [
        { financialYear: "2024-2025", annualTurnover: 800000, verificationStatus: "verified", statutoryAuditorCertified: true, udin: "25011223BKAABB1122" },
        { financialYear: "2025-2026", annualTurnover: 900000, verificationStatus: "verified", statutoryAuditorCertified: true, udin: "25011223BKAABB1122" },
      ],
    });

    assert.equal(strongNaResult.dimensions.technicalCapability.status, "Not Applicable");
    assert.equal(strongNaResult.dimensions.locationSuitability.status, "Not Applicable");
    assert.equal(strongNaResult.dimensions.financialSuitability.eligibilityStatus, "Meets requirement");
    assert.equal(strongNaResult.overallStatus, "Strong Profile Match");
    assert.equal(strongNaResult.cardLabel, "Profile Match – High");
  });

  it("does not reject out-of-state companies unless an explicit delivery restriction excludes them", () => {
    const interstateResult = evaluateTenderProfileAssessment(getTenderById("tnd-001"), {
      industry: "Electrical & Solar",
      businessDescription: "Rooftop solar photovoltaic systems installation.",
      location: { city: "Pune", state: "Maharashtra" },
      financialRecords: [
        { financialYear: "2025-2026", annualTurnover: 2000000, verificationStatus: "self_declared" },
      ],
    });
    assert.equal(
      interstateResult.dimensions.locationSuitability.status,
      "Location information available – further verification required"
    );
    assert.notEqual(interstateResult.overallStatus, "Not Matched");
    assert.equal(interstateResult.overallStatus, "Partial Profile Match");

    const explicitRestrictedTender = {
      id: "restricted-loc-tender",
      title: "Local Electrical Maintenance",
      description: "Electrical maintenance services.",
      location: "Bengaluru, Karnataka",
      extractionData: {
        fields: {
          deliveryConditions: {
            value: [{ condition: "Only bidders registered in Karnataka may participate." }],
            status: "extracted",
          },
        },
      },
    };
    const excludedResult = evaluateTenderProfileAssessment(explicitRestrictedTender, {
      industry: "Electrical Maintenance",
      businessDescription: "Electrical maintenance services.",
      location: { city: "Pune", state: "Maharashtra" },
    });
    assert.equal(excludedResult.dimensions.locationSuitability.status, "Incompatible");
    assert.equal(excludedResult.overallStatus, "Not Matched");
  });

  it("separates financial eligibility from missing tender financial metadata and covers Low/Not Matched states", () => {
    const tenderWithoutEstOrEmd = {
      id: "fin-separation",
      title: "Web Redressal Portal Development",
      description: "Web portal frontend development.",
      location: "Bengaluru, Karnataka",
      eligibilityRequirements: [
        { criterion: "Annual Turnover", requirement: "Minimum annual turnover of ₹10,00,000 in the last financial year.", isMandatory: true },
      ],
    };

    const lowGapResult = evaluateTenderProfileAssessment(tenderWithoutEstOrEmd, {
      industry: "Software Development",
      businessDescription: "Web portal frontend development.",
      location: { city: "Bengaluru", state: "Karnataka" },
      financialRecords: [],
    });
    assert.equal(lowGapResult.dimensions.financialSuitability.eligibilityStatus, "Information unavailable");
    assert.equal(lowGapResult.dimensions.financialSuitability.metadata.estimatedTenderValue, "Not available");
    assert.equal(lowGapResult.dimensions.financialSuitability.metadata.emd, "Not available");
    assert.equal(lowGapResult.dimensions.financialSuitability.metadata.tenderFee, "Not available");
    assert.equal(lowGapResult.overallStatus, "Partial Profile Match"); // Relevant + city match

    const lowNoSupportResult = evaluateTenderProfileAssessment(tenderWithoutEstOrEmd, {
      industry: "Software Development",
      businessDescription: "Web portal frontend development.",
      location: { city: "Mumbai", state: "Maharashtra" },
      financialRecords: [],
    });
    assert.equal(lowNoSupportResult.overallStatus, "Low Profile Match");
    assert.equal(lowNoSupportResult.cardLabel, "Profile Match – Low");

    const notRelevantResult = evaluateTenderProfileAssessment(tenderWithoutEstOrEmd, {
      industry: "Textiles & Apparel",
      businessDescription: "Cotton uniform tailoring and garment stitching.",
      location: { city: "Bengaluru", state: "Karnataka" },
    });
    assert.equal(notRelevantResult.overallStatus, "Not Matched");
    assert.equal(notRelevantResult.cardLabel, "Not Matched");
  });
});
