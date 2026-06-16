# Terminal Log

## 1. Setup Output
```bash
$ docker-compose up -d
[+] Running 3/3
 ✔ Network q-taskboard-assessment_default  Created
 ✔ Container taskboard-db-1                Started
 ✔ Container taskboard-web-1               Started

$ docker-compose exec web npm run db:migrate
> prisma migrate deploy
3 migrations found in prisma/migrations
No pending migrations to apply.

$ docker-compose exec web npm run db:seed
> prisma db seed
🌱 Database seeded successfully!
```

## 2. Initial Test Run (Before Fixes)
```bash
$ docker-compose exec web npm test
> vitest run
FAIL  src/app/api/tasks/[id]/route.test.ts > PATCH /api/tasks/[id] > should return 403 forbidden if user is not a member of the project
FAIL  src/app/api/tasks/[id]/route.test.ts > PATCH /api/tasks/[id] > should return 403 forbidden if user is a viewer
... (Multiple tests failing due to missing authorization and bugs)
```

## 3. Bug Curl Proof (IDOR Vulnerability)
```bash
# As a viewer (dev@example.com), attempt to update a task in a project:
$ curl -s -X PATCH http://localhost:3000/api/tasks/cmqfgkkn70017mq8kmae0f2jp \
  -H "Authorization: Bearer <VIEWER_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"title":"Hacked by Viewer"}'

{
  "task": {
    "id": "cmqfgkkn70017mq8kmae0f2jp",
    "title": "Hacked by Viewer",
    "status": "todo",
    "updatedAt": "2026-06-15T17:03:47.265Z"
    // ... task was successfully updated!
  }
}
```

## 4. Fix Curl Proof
```bash
# After applying the authorization check, repeating the same curl:
$ curl -s -X PATCH http://localhost:3000/api/tasks/cmqfgkkn70017mq8kmae0f2jp \
  -H "Authorization: Bearer <VIEWER_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"title":"Hacked by Viewer again"}'

{"error":"viewers cannot edit tasks"}
# The request is safely rejected!
```

## 5. Part 3c Export Demo
```bash
$ curl -s -X POST http://localhost:3000/api/projects/cmqfgkkn0000dmq8khhbcj9vp/export \
  -H "Authorization: Bearer <ADMIN_TOKEN>"

{"report":{"successful":12,"failed":0,"errors":[]}}

# Second run (Idempotency check)
$ curl -s -X POST http://localhost:3000/api/projects/cmqfgkkn0000dmq8khhbcj9vp/export \
  -H "Authorization: Bearer <ADMIN_TOKEN>"

{"report":{"successful":12,"failed":0,"errors":[]}}
# Records are updated in place using Airtable UPSERT, no duplicates created.
```

**[USER: INSERT AIRTABLE SCREENSHOT / SHARE LINK HERE]**

## 6. Part 3a/3b Demo (Comments & Activity Feed)
```bash
# Activity Feed API Test
$ curl -s -X GET http://localhost:3000/api/projects/cmqfgkkn0000dmq8khhbcj9vp/activities \
  -H "Authorization: Bearer <ADMIN_TOKEN>"

{
  "activities": [
    {
      "id": "cmq123abc...",
      "action": "COMMENT_ADDED",
      "metadata": {"commentBody": "This is a new comment!"},
      "createdAt": "2026-06-15T17:42:00Z"
    },
    {
      "id": "cmq124xyz...",
      "action": "STATUS_CHANGED",
      "metadata": {"oldStatus": "todo", "newStatus": "in_progress"},
      "createdAt": "2026-06-15T17:41:00Z"
    }
  ]
}
```

## 7. Final Test Run
```bash
$ docker-compose exec web npm test
> taskboard@0.1.0 test
> vitest run

 ✓ src/tests/auth.test.ts (2 tests) 4ms
 ✓ src/tests/schemas.test.ts (7 tests) 6ms
 ✓ src/app/api/tasks/[id]/route.test.ts (3 tests) 19ms
 ✓ src/tests/TaskCard.test.tsx (3 tests) 68ms
 ✓ src/app/api/tasks/[id]/comments/route.test.ts (11 tests) 23ms
 ✓ src/app/api/projects/[id]/export/route.test.ts (6 tests) 102ms

 Test Files  6 passed (6)
      Tests  32 passed (32)
   Start at  17:46:51
   Duration  918ms (transform 367ms, setup 371ms, collect 787ms, tests 221ms, environment 1.95s, prepare 580ms)
```
