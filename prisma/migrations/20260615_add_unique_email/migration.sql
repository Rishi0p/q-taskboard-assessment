-- AlterTable: add unique constraint to users.email
CREATE UNIQUE INDEX IF NOT EXISTS "users_email_key" ON "users"("email");
