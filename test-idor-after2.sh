#!/bin/bash
ADMIN_TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/login -H "Content-Type: application/json" -d '{"email":"meera@taskboard.dev","password":"password123"}' | jq -r '.token')
# Find Q3 Launch project ID
PROJ_ID=$(curl -s -H "Authorization: Bearer $ADMIN_TOKEN" http://localhost:3000/api/projects | jq -r '.projects[] | select(.name == "Q3 Launch") | .id')
TASK_ID=$(curl -s -H "Authorization: Bearer $ADMIN_TOKEN" http://localhost:3000/api/projects/$PROJ_ID/tasks | jq -r '.tasks[0].id')
echo "Target Task ID: $TASK_ID"

# Try as dev@example.com (viewer on Q3 Launch)
VIEWER_TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/login -H "Content-Type: application/json" -d '{"email":"dev@example.com","password":"password123"}' | jq -r '.token')

echo "After fix output (as viewer):"
curl -s -X PATCH http://localhost:3000/api/tasks/$TASK_ID \
  -H "Authorization: Bearer $VIEWER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Hacked by Viewer"}' | jq .
