import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "./route";
import { prisma } from "@/lib/prisma";
import * as auth from "@/lib/auth";

// ── mocks ──────────────────────────────────────────────────────────────────
const mockPrisma = vi.hoisted(() => {
  const m: any = {
    task: { findUnique: vi.fn() },
    comment: { findMany: vi.fn(), create: vi.fn() },
    activity: { create: vi.fn() },
  };
  m.$transaction = vi.fn(async (cb) => cb(m));
  return m;
});

vi.mock("@/lib/prisma", () => ({
  prisma: mockPrisma,
}));

vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return { ...actual, getCurrentUser: vi.fn(), getProjectMembership: vi.fn() };
});

const TASK = { id: "task_1", projectId: "proj_1" } as any;
const AUTHOR = { id: "user_1", name: "Alice", email: "alice@x.com" };
const COMMENT = {
  id: "comment_1",
  taskId: "task_1",
  body: "looks good",
  createdAt: new Date().toISOString(),
  author: AUTHOR,
};

function makeReq(method: string, body?: object) {
  return new NextRequest("http://localhost/api/tasks/task_1/comments", {
    method,
    body: body ? JSON.stringify(body) : undefined,
  });
}

const PARAMS = { params: Promise.resolve({ id: "task_1" }) };

// ── helpers ────────────────────────────────────────────────────────────────
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.task.findUnique).mockResolvedValue(TASK);
});

// ── GET ────────────────────────────────────────────────────────────────────
describe("GET /api/tasks/:id/comments", () => {
  it("returns 401 if not authenticated", async () => {
    vi.mocked(auth.getCurrentUser).mockResolvedValue(null);
    const res = await GET(makeReq("GET"), PARAMS);
    expect(res.status).toBe(401);
  });

  it("returns 404 if task does not exist", async () => {
    vi.mocked(auth.getCurrentUser).mockResolvedValue(AUTHOR);
    vi.mocked(prisma.task.findUnique).mockResolvedValue(null);
    const res = await GET(makeReq("GET"), PARAMS);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: "task not found" });
  });

  it("returns 403 if user is not a project member", async () => {
    vi.mocked(auth.getCurrentUser).mockResolvedValue(AUTHOR);
    vi.mocked(auth.getProjectMembership).mockResolvedValue(null);
    const res = await GET(makeReq("GET"), PARAMS);
    expect(res.status).toBe(403);
  });

  it("returns comments in order for a member", async () => {
    vi.mocked(auth.getCurrentUser).mockResolvedValue(AUTHOR);
    vi.mocked(auth.getProjectMembership).mockResolvedValue({ role: "member" } as any);
    vi.mocked(prisma.comment.findMany).mockResolvedValue([COMMENT] as any);
    const res = await GET(makeReq("GET"), PARAMS);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.comments).toHaveLength(1);
    expect(data.comments[0].body).toBe("looks good");
  });

  it("returns comments for a viewer (read-only access)", async () => {
    vi.mocked(auth.getCurrentUser).mockResolvedValue(AUTHOR);
    vi.mocked(auth.getProjectMembership).mockResolvedValue({ role: "viewer" } as any);
    vi.mocked(prisma.comment.findMany).mockResolvedValue([COMMENT] as any);
    const res = await GET(makeReq("GET"), PARAMS);
    expect(res.status).toBe(200);
  });
});

// ── POST ───────────────────────────────────────────────────────────────────
describe("POST /api/tasks/:id/comments", () => {
  it("returns 401 if not authenticated", async () => {
    vi.mocked(auth.getCurrentUser).mockResolvedValue(null);
    const res = await POST(makeReq("POST", { body: "hello" }), PARAMS);
    expect(res.status).toBe(401);
  });

  it("returns 403 for a viewer — cannot post comments", async () => {
    vi.mocked(auth.getCurrentUser).mockResolvedValue(AUTHOR);
    vi.mocked(auth.getProjectMembership).mockResolvedValue({ role: "viewer" } as any);
    const res = await POST(makeReq("POST", { body: "hello" }), PARAMS);
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error).toBe("viewers cannot post comments");
  });

  it("returns 400 for an empty body", async () => {
    vi.mocked(auth.getCurrentUser).mockResolvedValue(AUTHOR);
    vi.mocked(auth.getProjectMembership).mockResolvedValue({ role: "member" } as any);
    const res = await POST(makeReq("POST", { body: "" }), PARAMS);
    expect(res.status).toBe(400);
  });

  it("creates a comment for a member", async () => {
    vi.mocked(auth.getCurrentUser).mockResolvedValue(AUTHOR);
    vi.mocked(auth.getProjectMembership).mockResolvedValue({ role: "member" } as any);
    vi.mocked(prisma.comment.create).mockResolvedValue(COMMENT as any);
    const res = await POST(makeReq("POST", { body: "looks good" }), PARAMS);
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.comment.body).toBe("looks good");
    expect(data.comment.author.name).toBe("Alice");
    expect(prisma.comment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ body: "looks good", taskId: "task_1" }),
      }),
    );
  });

  it("creates a comment for an admin", async () => {
    vi.mocked(auth.getCurrentUser).mockResolvedValue(AUTHOR);
    vi.mocked(auth.getProjectMembership).mockResolvedValue({ role: "admin" } as any);
    vi.mocked(prisma.comment.create).mockResolvedValue(COMMENT as any);
    const res = await POST(makeReq("POST", { body: "LGTM" }), PARAMS);
    expect(res.status).toBe(201);
  });

  it("confirms append-only: no PATCH or DELETE exports", async () => {
    // Dynamic import to inspect actual exports — ensures no edit/delete endpoints exist
    const mod = await import("./route");
    expect((mod as any).PATCH).toBeUndefined();
    expect((mod as any).DELETE).toBeUndefined();
  });
});
