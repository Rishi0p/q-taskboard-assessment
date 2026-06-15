#!/bin/bash
ADMIN_TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/login -H "Content-Type: application/json" -d '{"email":"meera@taskboard.dev","password":"password123"}' | jq -r '.token')
PROJ_ID=$(curl -s -H "Authorization: Bearer $ADMIN_TOKEN" http://localhost:3000/api/projects | jq -r '.projects[1].id')
TASK_ID=$(curl -s -H "Authorization: Bearer $ADMIN_TOKEN" http://localhost:3000/api/projects/$PROJ_ID/tasks | jq -r '.tasks[0].id')
echo "Target Task ID: $TASK_ID"

# Try as dev@example.com
VIEWER_TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/login -H "Content-Type: application/json" -d '{"email":"dev@example.com","password":"password123"}' | jq -r '.token')

echo "Before fix output:"
curl -s -X PATCH http://localhost:3000/api/tasks/$TASK_ID \
  -H "Authorization: Bearer $VIEWER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Hacked by Viewer"}' | jq .
