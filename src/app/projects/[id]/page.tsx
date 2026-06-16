"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, getToken, getStoredUser } from "@/lib/api-client";
import { Header } from "@/components/Header";
import { StatusColumn } from "@/components/StatusColumn";
import { TaskDetail } from "@/components/TaskDetail";
import type { ApiProjectDetail, ApiTask, TaskStatus, ApiActivity } from "@/types";
import { STATUS_ORDER } from "@/types";

type PageProps = { params: Promise<{ id: string }> };

export default function ProjectPage({ params }: PageProps) {
  const router = useRouter();
  const { id } = use(params);
  const queryClient = useQueryClient();

  const [activeTask, setActiveTask] = useState<ApiTask | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newColumn, setNewColumn] = useState<TaskStatus>("todo");
  const [error, setError] = useState<string | null>(null);

  const currentUser = getStoredUser();

  useEffect(() => {
    if (!getToken()) router.replace("/login");
  }, [router]);

  const { data, isLoading, error: queryError } = useQuery({
    queryKey: ["project", id],
    queryFn: () => apiFetch<{ project: ApiProjectDetail }>(`/api/projects/${id}`),
  });

  const { data: activityData } = useQuery({
    queryKey: ["activities", id],
    queryFn: () => apiFetch<{ activities: ApiActivity[] }>(`/api/projects/${id}/activities`),
    refetchInterval: 15000,
  });

  const createTask = useMutation({
    mutationFn: (input: { title: string; status: TaskStatus }) =>
      apiFetch<{ task: ApiTask }>(`/api/projects/${id}/tasks`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      setNewTitle("");
      queryClient.invalidateQueries({ queryKey: ["project", id] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : "create failed"),
  });

  const exportTasks = useMutation({
    mutationFn: () =>
      apiFetch<{ report: { successful: number; failed: number; errors: string[] } }>(
        `/api/projects/${id}/export`,
        { method: "POST" }
      ),
    onSuccess: (data) => {
      alert(`Export Complete!\nSuccessful: ${data.report.successful}\nFailed: ${data.report.failed}\nErrors: ${data.report.errors.join(", ")}`);
    },
    onError: (err) => {
      alert(`Export Failed: ${err instanceof Error ? err.message : "Unknown error"}`);
    },
  });

  const project = data?.project;

  // Derive current user's role from loaded project memberships
  const currentUserRole = project?.memberships.find(
    (m) => m.user.id === currentUser?.id,
  )?.role;
  const canAddTasks = currentUserRole === "admin" || currentUserRole === "member";

  const tasksByStatus: Record<TaskStatus, ApiTask[]> = {
    todo: [],
    in_progress: [],
    review: [],
    done: [],
  };
  if (project) {
    for (const t of project.tasks) {
      tasksByStatus[t.status].push(t);
    }
  }

  return (
    <div className="min-h-screen">
      <Header />

      <main className="max-w-7xl mx-auto px-6 py-8">
        <Link
          href="/dashboard"
          className="text-sm text-muted hover:text-white"
        >
          ← all projects
        </Link>

        {isLoading && <p className="text-muted text-sm mt-6">loading…</p>}
        {queryError && (
          <p className="text-sm text-red-400 mt-6">
            {queryError instanceof Error ? queryError.message : "failed to load"}
          </p>
        )}

        {project && (
          <>
            <div className="flex items-start justify-between mt-4 mb-8">
              <div>
                <h1 className="text-2xl font-semibold">{project.name}</h1>
                {project.description && (
                  <p className="text-sm text-muted mt-1 max-w-2xl">
                    {project.description}
                  </p>
                )}
                <p className="text-xs text-muted mt-2">
                  owner: {project.owner.name} · {project.memberships.length} members
                </p>
              </div>
              {canAddTasks && (
                <button
                  onClick={() => exportTasks.mutate()}
                  disabled={exportTasks.isPending}
                  className="bg-[#2D7FF9] hover:bg-[#1C6DE6] text-white text-sm font-medium rounded-md px-4 py-2 disabled:opacity-50 transition"
                >
                  {exportTasks.isPending ? "exporting..." : "export to airtable"}
                </button>
              )}
            </div>

            {canAddTasks ? (
              <section className="bg-surface border border-border rounded-lg p-4 mb-6">
                <h2 className="text-sm font-medium mb-3">add a task</h2>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newTitle.trim()) return;
                    setError(null);
                    createTask.mutate({ title: newTitle.trim(), status: newColumn });
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="task title"
                    className="flex-1 rounded-md bg-bg border border-border px-3 py-2 text-sm focus:border-accent focus:outline-none"
                  />
                  <select
                    value={newColumn}
                    onChange={(e) => setNewColumn(e.target.value as TaskStatus)}
                    className="rounded-md bg-bg border border-border px-3 py-2 text-sm focus:border-accent focus:outline-none"
                  >
                    {STATUS_ORDER.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={createTask.isPending}
                    className="bg-accent hover:bg-indigo-500 text-white text-sm font-medium rounded-md px-4 disabled:opacity-50"
                  >
                    add
                  </button>
                </form>
                {error && (
                  <p className="text-sm text-red-400 mt-2" role="alert">
                    {error}
                  </p>
                )}
              </section>
            ) : (
              <p className="text-xs text-muted mb-6 italic">viewers cannot add tasks</p>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {STATUS_ORDER.map((s) => (
                <StatusColumn
                  key={s}
                  status={s}
                  tasks={tasksByStatus[s]}
                  onTaskClick={setActiveTask}
                />
              ))}
            </div>

            <section className="mt-10">
              <h2 className="text-sm font-medium mb-3">members</h2>
              <ul className="bg-surface border border-border rounded-lg divide-y divide-border">
                {project.memberships.map((m) => (
                  <li
                    key={m.id}
                    className="px-4 py-3 flex items-center justify-between text-sm"
                  >
                    <span>{m.user.name}</span>
                    <span className="text-xs text-muted">
                      {m.user.email} · {m.role}
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="mt-10 mb-20">
              <h2 className="text-sm font-medium mb-3">recent activity</h2>
              {activityData?.activities && activityData.activities.length > 0 ? (
                <ul className="bg-surface border border-border rounded-lg divide-y divide-border">
                  {activityData.activities.map((act) => {
                    let desc = "";
                    if (act.action === "TASK_CREATED") {
                      desc = `created task "${act.metadata.title}"`;
                    } else if (act.action === "STATUS_CHANGED") {
                      desc = `moved "${act.task?.title || "a task"}" from ${act.metadata.oldStatus} to ${act.metadata.newStatus}`;
                    } else if (act.action === "ASSIGNEE_CHANGED") {
                      desc = `changed assignee on "${act.task?.title || "a task"}"`;
                    } else if (act.action === "COMMENT_ADDED") {
                      desc = `commented on "${act.task?.title || "a task"}"`;
                    }

                    return (
                      <li key={act.id} className="px-4 py-3 flex items-center gap-2 text-sm">
                        <span className="font-medium">{act.actor.name}</span>
                        <span className="text-muted">{desc}</span>
                        <span className="text-xs text-muted ml-auto">
                          {new Date(act.createdAt).toLocaleString()}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-muted">no recent activity</p>
              )}
            </section>
          </>
        )}
      </main>

      {activeTask && project && (
        <TaskDetail
          task={activeTask}
          projectId={id}
          members={project.memberships}
          currentUserRole={currentUserRole}
          onClose={() => setActiveTask(null)}
        />
      )}
    </div>
  );
}
