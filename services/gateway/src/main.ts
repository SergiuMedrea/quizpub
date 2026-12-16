import { ServiceName } from '@quizpub/contracts';
import { bootstrapService } from '@quizpub/nest-common';
import { AppModule } from './app.module';
import { RedisIoAdapter } from './realtime/redis-io.adapter';

void bootstrapService(ServiceName.Gateway, AppModule, async (app) => {
  // Socket.IO through Redis pub/sub, so several gateway instances can serve the same game.
  const adapter = new RedisIoAdapter(app);
  await adapter.connectToRedis();
  app.useWebSocketAdapter(adapter);
});
