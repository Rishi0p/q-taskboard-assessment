import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { signToken } from "@/lib/jwt";
import { loginSchema } from "@/schemas/auth";
import { badRequest, unauthorized } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") ?? req.headers.get("x-real-ip") ?? "unknown";
  const rateLimit = checkRateLimit(`login:${ip}`);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "too many requests, please try again later" },
      { status: 429, headers: { "Retry-After": String(Math.ceil(rateLimit.retryAfterMs / 1000)) } },
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest("invalid input", parsed.error.flatten());
  }

  const { password } = parsed.data;
  const email = parsed.data.email.toLowerCase().trim();
  const user = await prisma.user.findFirst({ where: { email } });
  if (!user) return unauthorized("invalid credentials");

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return unauthorized("invalid credentials");

  const token = signToken({ userId: user.id, email: user.email });
  return NextResponse.json({
    user: { id: user.id, email: user.email, name: user.name },
    token,
  });
}
