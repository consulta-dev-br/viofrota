import { cookies } from "next/headers";
import { db } from "./db";
import { generateOtp } from "./security";

const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

function cookieName(): string {
  return process.env.NODE_ENV === "production" ? "__Host-vf_session" : "vf_session";
}

export { generateOtp };

export async function createSession(userId: string, ttlSeconds = SESSION_TTL_SECONDS): Promise<string> {
  const token = await db.createSession(userId, ttlSeconds);
  const cookieStore = await cookies();
  cookieStore.set(cookieName(), token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: ttlSeconds,
    path: "/",
    priority: "high",
  });
  return token;
}

export async function getSessionToken(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get("__Host-vf_session")?.value || cookieStore.get("vf_session")?.value || null;
}

export async function getCurrentUser(): Promise<{
  id: string;
  email: string;
  createdAt: string;
  orgId: string;
  role: import("./db").OrgRole;
} | null> {
  const token = await getSessionToken();
  if (!token) return null;
  const ctx = await db.getSessionContext(token);
  if (!ctx) return null;
  return { id: ctx.user.id, email: ctx.user.email, createdAt: ctx.user.createdAt, orgId: ctx.orgId, role: ctx.role };
}

export async function revokeCurrentSession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(cookieName())?.value;
  if (token) await db.revokeSession(token);
  cookieStore.delete(cookieName());
}
