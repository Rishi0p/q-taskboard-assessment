import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getCurrentUser,
  unauthorized,
  forbidden,
  notFound,
  badRequest,
  getProjectMembership,
  canEditTasks,
} from "@/lib/auth";
import { updateTaskSchema } from "@/schemas/task";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Params) {
  const user = await getCurrentUser(req);
  if (!user) return unauthorized();

  const { id } = await params;

  const body = await req.json().catch(() => null);
  const parsed = updateTaskSchema.safeParse(body);
  if (!parsed.success) return badRequest("invalid input", parsed.error.flatten());

  const existing = await prisma.task.findUnique({ where: { id } });
  if (!existing) return notFound("task not found");

  const membership = await getProjectMembership(user.id, existing.projectId);
  if (!membership) return forbidden("you are not a member of this project");
  if (!canEditTasks(membership.role)) {
    return forbidden("viewers cannot edit tasks");
  }

  // validate that assignee (if provided) is a member of the project
  if (parsed.data.assigneeId) {
    const assigneeMembership = await getProjectMembership(parsed.data.assigneeId, existing.projectId);
    if (!assigneeMembership) {
      return badRequest("assignee is not a member of this project");
    }
  }

  const task = await prisma.$transaction(async (tx) => {
    const updated = await tx.task.update({
      where: { id },
      data: parsed.data,
      include: {
        assignee: { select: { id: true, name: true, email: true } },
      },
    });

    if (parsed.data.status && parsed.data.status !== existing.status) {
      await tx.activity.create({
        data: {
          projectId: existing.projectId,
          taskId: id,
          actorId: user.id,
          action: "STATUS_CHANGED",
          metadata: { oldStatus: existing.status, newStatus: parsed.data.status },
        },
      });
    }

    if (parsed.data.assigneeId !== undefined && parsed.data.assigneeId !== existing.assigneeId) {
      await tx.activity.create({
        data: {
          projectId: existing.projectId,
          taskId: id,
          actorId: user.id,
          action: "ASSIGNEE_CHANGED",
          metadata: { oldAssigneeId: existing.assigneeId, newAssigneeId: parsed.data.assigneeId },
        },
      });
    }

    return updated;
  });

  return NextResponse.json({ task });
}

export async function DELETE(req: NextRequest, { params }: Params) {
  const user = await getCurrentUser(req);
  if (!user) return unauthorized();

  const { id } = await params;

  const existing = await prisma.task.findUnique({ where: { id } });
  if (!existing) return notFound("task not found");

  const membership = await getProjectMembership(user.id, existing.projectId);
  if (!membership) return forbidden("you are not a member of this project");
  if (!canEditTasks(membership.role)) {
    return forbidden("viewers cannot delete tasks");
  }

  await prisma.task.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
