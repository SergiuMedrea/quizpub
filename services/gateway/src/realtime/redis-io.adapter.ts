import { Logger, type INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { env } from '@quizpub/nest-common';
import { createAdapter } from '@socket.io/redis-adapter';
import { createClient } from 'redis';
import type { Server, ServerOptions } from 'socket.io';

/**
 * Socket.IO adapter backed by Redis pub/sub: what makes server-side notifications scale.
 *
 * Without it, `io.to('game:42').emit(...)` reaches only the sockets connected to THIS
 * gateway instance. With it, every emit is also published on a Redis channel, and every
 * other gateway instance delivers it to its own sockets in that room. So it doesn't matter
 * which instance nginx sent a browser to, or which instance read the Kafka event.
 */
export class RedisIoAdapter extends IoAdapter {
  private readonly redisLogger = new Logger(RedisIoAdapter.name);
  private adapterConstructor?: ReturnType<typeof createAdapter>;

  constructor(app: INestApplicationContext) {
    super(app);
  }

  async connectToRedis(): Promise<void> {
    const pubClient = createClient({ url: env('REDIS_URL', 'redis://localhost:16379') });
    const subClient = pubClient.duplicate();
    for (const client of [pubClient, subClient]) {
      client.on('error', (err: Error) => this.redisLogger.warn(`Redis: ${err.message}`));
    }
    await Promise.all([pubClient.connect(), subClient.connect()]);
    this.adapterConstructor = createAdapter(pubClient, subClient);
    this.redisLogger.log('Socket.IO uses the Redis adapter');
  }

  override createIOServer(port: number, options?: ServerOptions): Server {
    const server = super.createIOServer(port, options) as Server;
    if (this.adapterConstructor) server.adapter(this.adapterConstructor);
    return server;
  }
}
