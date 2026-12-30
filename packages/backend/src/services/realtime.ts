/**
 * Realtime gateway abstraction.
 *
 * Wraps the Socket.IO server so other services (notify.ts, chat — Phase 2)
 * don't directly depend on the socket library. Today it stays inert until
 * `attachRealtime(httpServer)` is called from index.ts; emits no-op gracefully
 * while undefined.
 *
 * Each connected client joins a user-scoped room `user:<id>` after auth so
 * `emitToUser` is a single Socket.IO room emit, not a broadcast-and-filter.
 *
 * Sticky-session note: Railway routes a given client to one replica by default
 * via x-forwarded-for affinity. For multi-replica deploys, swap the in-process
 * adapter for `@socket.io/redis-adapter` so cross-replica emits work. Single
 * replica is the current default for per-hospital deploys (see ARCHITECTURE_MULTI_HOPITAL.md).
 */

import type { Server as IOServer } from 'socket.io';
import jwt from 'jsonwebtoken';
import type { JWTPayload } from '../types/index.js';
import { isTokenBlacklisted, isSessionExpired } from './session.js';
import { tokenFromCookieHeader } from './auth-cookie.js';

const JWT_SECRET = process.env.JWT_SECRET || 'hospital_secret_key_2024';

/**
 * Same checks as middleware/auth.ts `authenticate`: pinned algorithm, 24h
 * maximum age, full payload, password change done, not signed out, session
 * not ended (suspension, role change, deletion, inactivity). Returns the
 * user id, or null.
 */
export async function verifySocketToken(token: string): Promise<number | null> {
  try {
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'], maxAge: '24h' }) as JWTPayload;
    if (!decoded.id || !decoded.username || !decoded.role) return null;
    if (decoded.mcp === true) return null;
    if (await isTokenBlacklisted(token)) return null;
    if (await isSessionExpired(decoded.id, typeof decoded.iat === 'number' ? decoded.iat : undefined)) return null;
    return decoded.id;
  } catch {
    return null;
  }
}

/** Same host, or one of FRONTEND_URL's origins. */
export function socketOriginAllowed(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return false;
  const allowed = (process.env.FRONTEND_URL || 'http://localhost:3000').split(',').map(s => s.trim());
  if (allowed.includes(origin)) return true;
  try { return !!host && new URL(origin).host === host; } catch { return false; }
}

let io: IOServer | null = null;

export function attachRealtime(httpServer: import('http').Server): void {
  // Lazy import to avoid pulling socket.io into test bundles that don't need it.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  import('socket.io').then(({ Server }) => {
    io = new Server(httpServer, {
      path: '/socket.io',
      cors: {
        origin: (process.env.FRONTEND_URL || 'http://localhost:3000').split(',').map(s => s.trim()),
        credentials: false,
      },
      // Match the auth middleware: only accept tokens that pass JWT verification
      // with the pinned HS256 algorithm.
    });

    io.use((socket, next) => {
      const h = socket.handshake.headers;
      let token = (socket.handshake.auth?.token as string | undefined)
        || (h.authorization?.toString().replace(/^Bearer\s+/i, ''));
      if (!token) {
        // The browser app sends the httpOnly session cookie. Accept it only
        // from our own pages, so another site cannot open a socket that
        // rides on it.
        token = tokenFromCookieHeader(h.cookie);
        if (token && !socketOriginAllowed(h.origin, h.host)) return next(new Error('Origine refusée'));
      }
      if (!token) return next(new Error('Token requis'));
      verifySocketToken(token).then((userId) => {
        if (userId === null) return next(new Error('Token invalide'));
        (socket.data as { userId: number }).userId = userId;
        next();
      }, () => next(new Error('Token invalide')));
    });

    io.on('connection', (socket) => {
      const userId = (socket.data as { userId: number }).userId;
      socket.join(`user:${userId}`);

      // Chat channel subscription. Membership is verified against DB at
      // subscribe time so a client can't spy on a channel by guessing its id.
      socket.on('chat:subscribe', async (channelId: number) => {
        try {
          const { prisma } = await import('../config/db.js');
          const member = await prisma.channelMember.findUnique({
            where: { channelId_userId: { channelId: Number(channelId), userId } },
            select: { userId: true },
          });
          if (member) socket.join(`channel:${Number(channelId)}`);
        } catch { /* ignore — client will fall back to polling messages on focus */ }
      });

      socket.on('chat:unsubscribe', (channelId: number) => {
        socket.leave(`channel:${Number(channelId)}`);
      });
    });

    console.log('[REALTIME] Socket.IO gateway attached');
  }).catch((err) => {
    console.warn('[REALTIME] socket.io not available — notifications fall back to polling:', err.message);
  });
}

/**
 * Emit `event` with `payload` to all sockets owned by `userId`.
 * No-op if the gateway hasn't been attached yet (tests, early boot).
 */
export function emitToUser(userId: number, event: string, payload: unknown): void {
  if (!io) return;
  io.to(`user:${userId}`).emit(event, payload);
}

/**
 * Emit to a chat channel room (Phase 2). Stays here so chat doesn't need
 * its own gateway file — one realtime entry point for the whole app.
 */
export function emitToChannel(channelId: number, event: string, payload: unknown): void {
  if (!io) return;
  io.to(`channel:${channelId}`).emit(event, payload);
}

/** Close every live connection of a user (their sessions were ended). */
export function disconnectUser(userId: number): void {
  if (!io) return;
  io.in(`user:${userId}`).disconnectSockets(true);
}

export default { attachRealtime, emitToUser, emitToChannel, disconnectUser };
