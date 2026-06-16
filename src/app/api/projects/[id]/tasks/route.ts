import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getCurrentUser,
  unauthorized,
  forbidden,
  badRequest,
  getProjectMembership,
  canEditTasks,
} from "@/lib/auth";
import { createTaskSchema } from "@/schemas/task";

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  const user = await getCurrentUser(req);
  if (!user) return unauthorized();

  const { id: projectId } = await params;
  const membership = await getProjectMembership(user.id, projectId);
  if (!membership) return forbidden("you are not a member of this project");

  const q = req.nextUrl.searchParams.get("q");

  if (q) {
    // search across title and description using parameterized query to prevent SQL injection
    const tasks = await prisma.$queryRaw`
      SELECT id, project_id AS "projectId", title, description, status,
             assignee_id AS "assigneeId", created_by_id AS "createdById",
             position, created_at AS "createdAt", updated_at AS "updatedAt"
      FROM tasks
      WHERE project_id = ${projectId}
        AND (title ILIKE ${'%' + q + '%'} OR description ILIKE ${'%' + q + '%'})
      ORDER BY position ASC
    `;
    return NextResponse.json({ tasks });
  }

  const tasks = await prisma.task.findMany({
    where: { projectId },
    include: {
      assignee: { select: { id: true, name: true, email: true } },
    },
    orderBy: [{ status: "asc" }, { position: "asc" }],
  });

  return NextResponse.json({ tasks });
}

export async function POST(req: NextRequest, { params }: Params) {
  const user = await getCurrentUser(req);
  if (!user) return unauthorized();

  const { id: projectId } = await params;
  const membership = await getProjectMembership(user.id, projectId);
  if (!membership) return forbidden("you are not a member of this project");
  if (!canEditTasks(membership.role)) {
    return forbidden("viewers cannot create tasks");
  }

  const body = await req.json().catch(() => null);
  const parsed = createTaskSchema.safeParse(body);
  if (!parsed.success) return badRequest("invalid input", parsed.error.flatten());

  const status = parsed.data.status ?? "todo";

  // validate that assignee is a member of the project
  if (parsed.data.assigneeId) {
    const assigneeMembership = await getProjectMembership(parsed.data.assigneeId, projectId);
    if (!assigneeMembership) {
      return badRequest("assignee is not a member of this project");
    }
  }

  // place new task at the end of its column
  const last = await prisma.task.findFirst({
    where: { projectId, status },
    orderBy: { position: "desc" },
    select: { position: true },
  });

  const task = await prisma.$transaction(async (tx) => {
    const newTask = await tx.task.create({
      data: {
        projectId,
        title: parsed.data.title,
        description: parsed.data.description,
        status,
        assigneeId: parsed.data.assigneeId ?? null,
        createdById: user.id,
        position: (last?.position ?? -1) + 1,
      },
      include: {
        assignee: { select: { id: true, name: true, email: true } },
      },
    });

    await tx.activity.create({
      data: {
        projectId,
        taskId: newTask.id,
        actorId: user.id,
        action: "TASK_CREATED",
        metadata: { title: newTask.title },
      },
    });

    return newTask;
  });

  return NextResponse.json({ task }, { status: 201 });
}
