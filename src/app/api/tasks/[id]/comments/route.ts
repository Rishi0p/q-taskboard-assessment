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
import { createCommentSchema } from "@/schemas/comment";

type Params = { params: Promise<{ id: string }> };

/**
 * GET /api/tasks/:id/comments
 * Any project member (admin, member, viewer) can read comments.
 * Returns comments in chronological order (oldest first).
 */
export async function GET(req: NextRequest, { params }: Params) {
  const user = await getCurrentUser(req);
  if (!user) return unauthorized();

  const { id: taskId } = await params;

  const task = await prisma.task.findUnique({ where: { id: taskId } });
  if (!task) return notFound("task not found");

  const membership = await getProjectMembership(user.id, task.projectId);
  if (!membership) return forbidden("you are not a member of this project");

  const comments = await prisma.comment.findMany({
    where: { taskId },
    include: {
      author: { select: { id: true, name: true, email: true } },
    },
    orderBy: { createdAt: "asc" },
  });

  return NextResponse.json({ comments });
}

/**
 * POST /api/tasks/:id/comments
 * Only admin and member roles can post comments.
 * Viewers get 403.
 * Comments are append-only — no PATCH or DELETE endpoints exist.
 */
export async function POST(req: NextRequest, { params }: Params) {
  const user = await getCurrentUser(req);
  if (!user) return unauthorized();

  const { id: taskId } = await params;

  const task = await prisma.task.findUnique({ where: { id: taskId } });
  if (!task) return notFound("task not found");

  const membership = await getProjectMembership(user.id, task.projectId);
  if (!membership) return forbidden("you are not a member of this project");
  if (!canEditTasks(membership.role)) {
    return forbidden("viewers cannot post comments");
  }

  const body = await req.json().catch(() => null);
  const parsed = createCommentSchema.safeParse(body);
  if (!parsed.success) return badRequest("invalid input", parsed.error.flatten());

  const comment = await prisma.$transaction(async (tx) => {
    const newComment = await tx.comment.create({
      data: {
        taskId,
        authorId: user.id,
        body: parsed.data.body,
      },
      include: {
        author: { select: { id: true, name: true, email: true } },
      },
    });

    await tx.activity.create({
      data: {
        projectId: task.projectId,
        taskId,
        actorId: user.id,
        action: "COMMENT_ADDED",
        metadata: { commentBody: parsed.data.body },
      },
    });

    return newComment;
  });

  return NextResponse.json({ comment }, { status: 201 });
}
