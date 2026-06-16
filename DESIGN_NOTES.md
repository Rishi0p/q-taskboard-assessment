# Design Notes

## Part 3b: Activity Feed & Rollback Policy

For the Activity Feed feature, we faced an architectural decision: If the activity write fails, should the original change roll back?

**Decision:** Yes, the original change is rolled back.

**Reasoning:**
In a collaborative project management context, an "audit record" is often a strict compliance requirement to trace accountability (who changed what and when). If we were to use a fire-and-forget (eventual consistency) approach, a database failure could result in a state change (like a task being marked "Done") without any corresponding audit log, violating the integrity of the feed. By wrapping both the state mutation and the activity log creation within a single Prisma `$transaction`, we enforce strict consistency with minimal performance overhead.
