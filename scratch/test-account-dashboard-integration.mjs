import mongoose from "mongoose";
import connectDB from "../lib/db.js";
import MsmeProfile from "../models/MsmeProfile.js";
import Tender from "../models/Tender.js";
import User from "../models/User.js";
import { getAccountDashboardTenders } from "../lib/tender-data.js";
import {
  cleanupCreatedUser,
  createTestUser,
  createIntegrationRunId,
  startIntegrationTestServer,
} from "./integration-test-setup.mjs";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function requestAccountPage(baseUrl, sessionCookie) {
  const startedAt = performance.now();
  const response = await fetch(`${baseUrl}/account`, {
    headers: { Cookie: sessionCookie },
    signal: AbortSignal.timeout(20_000),
  });
  const html = await response.text();
  return { response, html, durationMs: Math.round(performance.now() - startedAt) };
}

async function run() {
  const runId = createIntegrationRunId();
  const email = `test-account-dashboard-${runId}@example.com`;
  const password = `AccountPass#${runId}!`;
  const tenderIds = Array.from({ length: 1295 }, (_, index) => `integration-${runId}-${index}`);
  const server = await startIntegrationTestServer({ production: true });
  let userId = null;

  try {
    await connectDB();
    await Tender.deleteMany({ source: "GEM", officialTenderId: { $in: tenderIds } });
    const now = new Date();
    await Tender.insertMany(
      tenderIds.map((officialTenderId, index) => ({
        source: "GEM",
        officialTenderId,
        title: `Integration dashboard tender ${index}`,
        submissionDeadline: new Date(Date.UTC(1900, 0, 1) + index * 60_000),
        firstSeenAt: now,
        lastSeenAt: now,
        lastFetchedAt: now,
      }))
    );

    const dashboardData = await getAccountDashboardTenders();
    const loadedGemTenders = dashboardData.tenders.filter((tender) => tender.source === "GEM");
    const estimatedGemCount = await Tender.estimatedDocumentCount();
    assert(loadedGemTenders.length === 8, "Dashboard helper should load only eight GEM tenders.");
    assert(
      dashboardData.omittedGemCount === Math.max(estimatedGemCount - 8, 0),
      "Dashboard helper should report GEM tenders omitted from the preview."
    );

    const fixture = await createTestUser(User, server.baseUrl, {
      name: "Account Dashboard Integration User",
      email,
      password,
    });
    userId = fixture.userId;

    const profileResponse = await fetch(`${server.baseUrl}/api/profile`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: fixture.sessionCookie,
      },
      body: JSON.stringify({
        legalName: `Account Dashboard Test Company ${runId}`,
        tradeName: "Dashboard Test Works",
        udyamRegistrationNumber: `UDYAM-TEST-${runId.slice(-7)}`,
        msmeCategory: "Small",
        constitutionType: "Private Limited",
        industry: "Engineering",
        businessDescription: "Integration-test business profile.",
        registeredAddress: "Test Industrial Estate",
        city: "Tawang",
        state: "Arunachal Pradesh",
        pincode: "790104",
        contactPerson: "Test Contact",
        contactPhone: "+91 9436022334",
        contactEmail: email,
        businessWebsite: "https://dashboard-test.example.com",
      }),
    });
    assert(profileResponse.status === 201, "Test user profile should be created successfully.");

    const firstPage = await requestAccountPage(server.baseUrl, fixture.sessionCookie);
    assert(firstPage.response.status === 200, "Authenticated account request should return 200.");
    assert(firstPage.html.includes("Your MSME Account"), "Account page should render its heading.");
    assert(firstPage.html.includes(email), "Account page should render the signed-in user.");
    assert(
      firstPage.html.includes("Account Dashboard Test Company"),
      "Account page should render the test user's profile."
    );
    assert(
      firstPage.html.includes("Showing a sample of live GEM tenders."),
      "Account page should explain that it displays a bounded GEM tender sample."
    );
    const renderedFixtureTitles = new Set(
      [...firstPage.html.matchAll(/Integration dashboard tender \d+/g)].map(
        ([title]) => title
      )
    );
    assert(renderedFixtureTitles.size <= 8, "Account page should not render the full GEM catalogue.");

    const refresh = await requestAccountPage(server.baseUrl, fixture.sessionCookie);
    assert(refresh.response.status === 200, "Refreshing the authenticated account should return 200.");

    const invalidLogin = await fetch(`${server.baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "incorrect-password" }),
    });
    assert(invalidLogin.status === 401, "Invalid credentials should still be rejected.");

    const logout = await fetch(`${server.baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: fixture.sessionCookie },
      redirect: "manual",
    });
    assert(logout.status === 307, "Logout should preserve the existing redirect behavior.");

    const unauthenticated = await fetch(`${server.baseUrl}/account`, {
      redirect: "manual",
    });
    assert(
      unauthenticated.status === 307 &&
        unauthenticated.headers.get("location")?.includes("/login"),
      "Unauthenticated account access should redirect to login."
    );

    console.log("Account dashboard integration passed.");
    console.log(
      `Authenticated /account response times: ${firstPage.durationMs}ms initial, ${refresh.durationMs}ms refresh.`
    );
    console.log(`Dashboard preview: ${loadedGemTenders.length} GEM records loaded.`);
  } finally {
    await connectDB();
    if (userId) {
      await cleanupCreatedUser(User, MsmeProfile, userId, email);
    }
    await Tender.deleteMany({ source: "GEM", officialTenderId: { $in: tenderIds } });
    await mongoose.disconnect();
    await server.stop();
  }
}

run().catch((error) => {
  console.error("Account dashboard integration failed:", error.message);
  process.exitCode = 1;
});
