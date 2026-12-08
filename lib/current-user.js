import { cookies } from "next/headers";
import mongoose from "mongoose";
import connectDB from "./db";
import User from "../models/User";
import { readSession, SESSION_COOKIE } from "./session";

function logPerformance(label, startedAt) {
  if (process.env.NODE_ENV === "development") {
    console.info(`[PERF] ${label}: ${Math.round(performance.now() - startedAt)}ms`);
  }
}

export async function getCurrentUser() {
  const startedAt = performance.now();
  const cookieStartedAt = performance.now();
  const cookieStore = await cookies();
  logPerformance("Account cookie retrieval", cookieStartedAt);

  const sessionStartedAt = performance.now();
  const session = readSession(cookieStore.get(SESSION_COOKIE)?.value);
  logPerformance("Account session verification", sessionStartedAt);

  if (session.state !== "ok") {
    logPerformance("Account authentication total", startedAt);
    return { user: null, sessionState: session.state };
  }

  if (!mongoose.isValidObjectId(session.sub)) {
    logPerformance("Account authentication total", startedAt);
    return { user: null, sessionState: "invalid" };
  }

  try {
    const connectionStartedAt = performance.now();
    await connectDB();
    logPerformance("Account user MongoDB connection", connectionStartedAt);

    const queryStartedAt = performance.now();
    const record = await User.findById(session.sub).select("name email role createdAt");
    logPerformance("Account user query", queryStartedAt);

    if (!record) {
      logPerformance("Account authentication total", startedAt);
      return { user: null, sessionState: "invalid" };
    }

    logPerformance("Account authentication total", startedAt);
    return {
      user: {
        id: record._id.toString(),
        name: record.name,
        email: record.email,
        role: record.role,
        createdAt: record.createdAt,
      },
      sessionState: "ok",
    };
  } catch {
    logPerformance("Account authentication failure", startedAt);
    console.error("Failed to load the signed-in user from the database.");
    return { user: null, sessionState: "error" };
  }
}
