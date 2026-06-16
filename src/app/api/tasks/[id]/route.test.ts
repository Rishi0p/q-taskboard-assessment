import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { PATCH } from "./route";
import { prisma } from "@/lib/prisma";
import * as auth from "@/lib/auth";

const mockPrisma = vi.hoisted(() => {
  const m: any = {
    task: { findUnique: vi.fn(), update: vi.fn() },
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
  return {
    ...actual,
    getCurrentUser: vi.fn(),
    getProjectMembership: vi.fn(),
  };
});

describe("PATCH /api/tasks/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should return 403 forbidden if user is not a member of the project", async () => {
    vi.mocked(auth.getCurrentUser).mockResolvedValue({ id: "user_1", email: "a@b.com", name: "User" });
    vi.mocked(prisma.task.findUnique).mockResolvedValue({ id: "task_1", projectId: "proj_1" } as any);
    vi.mocked(auth.getProjectMembership).mockResolvedValue(null);

    const req = new NextRequest("http://localhost/api/tasks/task_1", {
      method: "PATCH",
      body: JSON.stringify({ title: "new title" }),
    });

    const res = await PATCH(req, { params: Promise.resolve({ id: "task_1" }) });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe("you are not a member of this project");
  });

  it("should return 403 forbidden if user is a viewer", async () => {
    vi.mocked(auth.getCurrentUser).mockResolvedValue({ id: "user_1", email: "a@b.com", name: "User" });
    vi.mocked(prisma.task.findUnique).mockResolvedValue({ id: "task_1", projectId: "proj_1" } as any);
    vi.mocked(auth.getProjectMembership).mockResolvedValue({ role: "viewer" } as any);

    const req = new NextRequest("http://localhost/api/tasks/task_1", {
      method: "PATCH",
      body: JSON.stringify({ title: "new title" }),
    });

    const res = await PATCH(req, { params: Promise.resolve({ id: "task_1" }) });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe("viewers cannot edit tasks");
  });

  it("should allow update if user is an admin or member", async () => {
    vi.mocked(auth.getCurrentUser).mockResolvedValue({ id: "user_1", email: "a@b.com", name: "User" });
    vi.mocked(prisma.task.findUnique).mockResolvedValue({ id: "task_1", projectId: "proj_1" } as any);
    vi.mocked(auth.getProjectMembership).mockResolvedValue({ role: "member" } as any);
    vi.mocked(prisma.task.update).mockResolvedValue({ id: "task_1", title: "new title" } as any);

    const req = new NextRequest("http://localhost/api/tasks/task_1", {
      method: "PATCH",
      body: JSON.stringify({ title: "new title" }),
    });

    const res = await PATCH(req, { params: Promise.resolve({ id: "task_1" }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.task.title).toBe("new title");
    expect(prisma.task.update).toHaveBeenCalled();
  });
});
