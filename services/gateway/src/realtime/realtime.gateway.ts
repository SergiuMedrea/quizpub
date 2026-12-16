import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayInit,
} from '@nestjs/websockets';
import { gameRoom, RealtimeEvent, type AuthUser, type EventEnvelope } from '@quizpub/contracts';
import { hostname } from 'node:os';
import type { Server, Socket } from 'socket.io';
import { LocalTokenVerifier } from '../tokens/local-token-verifier';
import { GameAccess } from './game-access.service';

/** Which container answered: shown to the browser so the load balancing is visible. */
export const INSTANCE = process.env.INSTANCE_NAME ?? hostname();

interface SocketData {
  user: AuthUser;
  token: string;
}

/**
 * Socket.IO endpoint (path /socket.io) for server-side notifications. The contract is in
 * packages/contracts/src/realtime.ts:
 *
 *   connect with auth: { token }  ->  emit 'join' { gameId }  ->  receive 'event' envelopes
 *
 * The socket is authenticated once, in the handshake, with the same JWT as the REST calls.
 * Pushing to a room goes through the Redis adapter, so it reaches every gateway instance.
 */
@WebSocketGateway()
export class RealtimeGateway implements OnGatewayInit {
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  private readonly server!: Server;

  constructor(
    private readonly verifier: LocalTokenVerifier,
    private readonly access: GameAccess,
  ) {}

  /** Handshake middleware: a socket without a valid token is refused before it is connected. */
  afterInit(server: Server): void {
    server.use((socket, next) => {
      const token = (socket.handshake.auth as { token?: unknown }).token;
      if (typeof token !== 'string') return next(new Error('Missing token'));
      this.verifier
        .verify(token)
        .then((user) => {
          socket.data = { user, token } satisfies SocketData;
          next();
        })
        .catch(() => next(new Error('Invalid or expired token')));
    });
  }

  @SubscribeMessage(RealtimeEvent.Join)
  async join(@ConnectedSocket() socket: Socket, @MessageBody() body: { gameId?: unknown }) {
    const { user, token } = socket.data as SocketData;
    if (!user || typeof body?.gameId !== 'string') return { ok: false, error: 'gameId is required' };
    try {
      await this.access.assertCanFollow(user, token, body.gameId);
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
    await socket.join(gameRoom(body.gameId));
    this.logger.log(`${user.role} ${user.name ?? user.sub} follows game ${body.gameId} on ${INSTANCE}`);
    return { ok: true, instance: INSTANCE };
  }

  /** Sends an event to everyone following the game, on every gateway instance. */
  emitToGame(event: EventEnvelope): void {
    this.server.to(gameRoom(event.gameId)).emit(RealtimeEvent.Event, event);
  }
}
