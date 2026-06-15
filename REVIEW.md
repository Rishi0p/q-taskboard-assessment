# Code Review for TaskBoard

This document lists the top 4 issues found in the TaskBoard application, prioritized by business impact.

## 1. Missing Authorization on Task Updates (IDOR)
- **File:** `src/app/api/tasks/[id]/route.ts` (Line 26)
- **Category:** Security
- **Severity:** Critical
- **Description:** The `PATCH /api/tasks/[id]` route does not verify if the authenticated user is a member of the project or has the correct role before updating the task. This allows any authenticated user to modify any task in the entire system, leading to a critical Insecure Direct Object Reference (IDOR) vulnerability.
- **Recommended Fix:** Add project membership and role verification checks before updating the task, identical to the checks in the `DELETE` route.

**Bug Proof (Before Fix):**
```bash
# As a viewer (dev@example.com), attempt to update a task in a project:
curl -s -X PATCH http://localhost:3000/api/tasks/cmqfgkkn70017mq8kmae0f2jp \
  -H "Authorization: Bearer <VIEWER_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"title":"Hacked by Viewer"}'
```
*Response (Bug in Action):*
```json
{
  "task": {
    "id": "cmqfgkkn70017mq8kmae0f2jp",
    "projectId": "cmqfgkkn0000dmq8khhbcj9vp",
    "title": "Hacked by Viewer",
    "description": "Detail for: Audit current onboarding emails",
    "status": "todo",
    "assigneeId": "cmqfgkkmw0004mq8kzvlnlpeo",
    "createdById": "cmqfgkkmv0001mq8kl50x2ov1",
    "position": 3,
    "createdAt": "2026-06-15T16:59:37.219Z",
    "updatedAt": "2026-06-15T17:03:47.265Z",
    "assignee": {
      "id": "cmqfgkkmw0004mq8kzvlnlpeo",
      "name": "Lina Joshi",
      "email": "lina@example.com"
    }
  }
}
```

## 2. SQL Injection in Task Search
- **File:** `src/app/api/projects/[id]/tasks/route.ts` (Lines 27-33)
- **Category:** Security
- **Severity:** High
- **Description:** The task search endpoint accepts a `q` parameter and directly interpolates it into a raw SQL query string using `prisma.$queryRawUnsafe`. This exposes the application to SQL Injection attacks, allowing malicious users to execute arbitrary SQL commands.
- **Recommended Fix:** Use parameterized queries via Prisma's `$queryRaw` tagged template literal instead of `$queryRawUnsafe` with direct string interpolation.

## 3. Password Hash Leakage via API
- **File:** `src/app/api/projects/[id]/route.ts` (Lines 28-36)
- **Category:** Security / Data Privacy
- **Severity:** High
- **Description:** When fetching project details, the query includes `owner: true` and `memberships: { include: { user: true } }`. Because the `User` Prisma model includes the `passwordHash` field, this exposes the password hashes of all project members and owners to anyone who can view the project.
- **Recommended Fix:** Explicitly select only the required fields (e.g., `id`, `name`, `email`) when including users in Prisma queries to prevent leaking sensitive data.

## 4. Lack of Validation for Task Assignees
- **File:** `src/app/api/tasks/[id]/route.ts` and `src/app/api/projects/[id]/tasks/route.ts`
- **Category:** Data Integrity
- **Severity:** Medium
- **Description:** When creating or updating a task, there is no server-side validation to ensure the provided `assigneeId` belongs to an actual member of the project. A malicious user or an API bug could assign a task to a user who has no access to the project.
- **Recommended Fix:** Add a verification step before task creation or update to ensure that if `assigneeId` is provided, a corresponding `Membership` record exists for that user and project.
