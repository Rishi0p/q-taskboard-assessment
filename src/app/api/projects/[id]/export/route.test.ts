import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { prisma } from "@/lib/prisma";
import * as auth from "@/lib/auth";
import { airtable } from "@/lib/airtable-mock";

// ── mocks ──────────────────────────────────────────────────────────────────
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: vi.fn() },
    task: { findMany: vi.fn() },
  },
}));

vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return { ...actual, getCurrentUser: vi.fn(), getProjectMembership: vi.fn() };
});

const PROJECT = { id: "proj_1" };
const AUTHOR = { id: "user_1", name: "Alice", email: "alice@x.com" };
const TASKS = [
  { id: "task_1", projectId: "proj_1", title: "Task 1", status: "todo", createdAt: new Date(), updatedAt: new Date() },
  { id: "task_2", projectId: "proj_1", title: "Task 2", status: "in_progress", createdAt: new Date(), updatedAt: new Date() },
];

function makeReq() {
  return new NextRequest("http://localhost/api/projects/proj_1/export", { method: "POST" });
}

const PARAMS = { params: Promise.resolve({ id: "proj_1" }) };

// ── helpers ────────────────────────────────────────────────────────────────
beforeEach(() => {
  vi.clearAllMocks();
  airtable.__reset();
  process.env.NODE_ENV = "test"; // ensures we use the mock
  vi.mocked(prisma.project.findUnique).mockResolvedValue(PROJECT as any);
  vi.mocked(prisma.task.findMany).mockResolvedValue(TASKS as any);
});

// ── Tests ──────────────────────────────────────────────────────────────────
describe("POST /api/projects/:id/export", () => {
  it("returns 401 if not authenticated", async () => {
    vi.mocked(auth.getCurrentUser).mockResolvedValue(null);
    const res = await POST(makeReq(), PARAMS);
    expect(res.status).toBe(401);
  });

  it("returns 404 if project does not exist", async () => {
    vi.mocked(auth.getCurrentUser).mockResolvedValue(AUTHOR);
    vi.mocked(prisma.project.findUnique).mockResolvedValue(null);
    const res = await POST(makeReq(), PARAMS);
    expect(res.status).toBe(404);
  });

  it("returns 403 for viewers", async () => {
    vi.mocked(auth.getCurrentUser).mockResolvedValue(AUTHOR);
    vi.mocked(auth.getProjectMembership).mockResolvedValue({ role: "viewer" } as any);
    const res = await POST(makeReq(), PARAMS);
    expect(res.status).toBe(403);
  });

  it("exports successfully for admin/member", async () => {
    vi.mocked(auth.getCurrentUser).mockResolvedValue(AUTHOR);
    vi.mocked(auth.getProjectMembership).mockResolvedValue({ role: "member" } as any);
    
    const res = await POST(makeReq(), PARAMS);
    expect(res.status).toBe(200);
    const data = await res.json();
    
    expect(data.report).toEqual({ successful: 2, failed: 0, errors: [] });
    expect(airtable.__getRecordCount()).toBe(2);
    
    // Check idempotent behavior: run again
    const res2 = await POST(makeReq(), PARAMS);
    expect(res2.status).toBe(200);
    const data2 = await res2.json();
    expect(data2.report).toEqual({ successful: 2, failed: 0, errors: [] });
    
    // Record count should remain 2 (upserts performed)
    expect(airtable.__getRecordCount()).toBe(2);
  });

  it("handles transient errors with retries gracefully", async () => {
    vi.mocked(auth.getCurrentUser).mockResolvedValue(AUTHOR);
    vi.mocked(auth.getProjectMembership).mockResolvedValue({ role: "admin" } as any);
    
    // Simulate rate limiting by forcing random to trigger error on first attempt, then pass
    let attempts = 0;
    const randomSpy = vi.spyOn(Math, "random").mockImplementation(() => {
      attempts++;
      return attempts <= 1 ? 0.1 : 0.9;
    });
    airtable.__setFailureRate(0.5, "rate-limit");
    
    const res = await POST(makeReq(), PARAMS);
    expect(res.status).toBe(200);
    
    const data = await res.json();
    expect(data.report.successful).toBe(2);

    randomSpy.mockRestore();
  });

  it("does not fail entire export if a permanent error occurs", async () => {
    vi.mocked(auth.getCurrentUser).mockResolvedValue(AUTHOR);
    vi.mocked(auth.getProjectMembership).mockResolvedValue({ role: "admin" } as any);
    
    // Force permanent errors for all attempts
    airtable.__setFailureRate(1, "server-error");
    
    const res = await POST(makeReq(), PARAMS);
    expect(res.status).toBe(200);
    
    const data = await res.json();
    expect(data.report.successful).toBe(0);
    expect(data.report.failed).toBeGreaterThan(0);
    expect(data.report.errors.length).toBeGreaterThan(0);
  });
});
