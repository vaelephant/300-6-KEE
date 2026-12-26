import "server-only";
import { randomBytes } from "node:crypto";
import { opsEnv } from "./env";

export type OpsSession = {
  id: string;
  userId: string;
  displayName: string;
  email: string;
  upstreamToken: string;
  createdAt: number;
  lastSeenAt: number;
};

const MAX_SESSIONS = 200;
const globalStore = globalThis as typeof globalThis & { __keeOpsSessions?: Map<string, OpsSession> };
const sessions = globalStore.__keeOpsSessions ?? new Map<string, OpsSession>();
globalStore.__keeOpsSessions = sessions;

function prune(now: number) {
  const env = opsEnv();
  for (const [id, session] of sessions) {
    const idle = now - session.lastSeenAt > env.sessionIdleMinutes * 60_000;
    const absolute = now - session.createdAt > env.sessionAbsoluteHours * 3_600_000;
    if (idle || absolute) sessions.delete(id);
  }
  while (sessions.size > MAX_SESSIONS) {
    const oldest = sessions.keys().next().value;
    if (!oldest) break;
    sessions.delete(oldest);
  }
}

export function createSession(input: Omit<OpsSession, "id" | "createdAt" | "lastSeenAt">): OpsSession {
  const now = Date.now();
  prune(now);
  const session: OpsSession = {
    ...input,
    id: randomBytes(32).toString("hex"),
    createdAt: now,
    lastSeenAt: now,
  };
  sessions.set(session.id, session);
  return session;
}

export function readSession(id: string | undefined): OpsSession | null {
  if (!id) return null;
  const now = Date.now();
  prune(now);
  const session = sessions.get(id);
  if (!session) return null;
  session.lastSeenAt = now;
  return session;
}

export function destroySession(id: string | undefined) {
  if (id) sessions.delete(id);
}

export const SESSION_COOKIE = "kee_ops_sid";
