import { Module } from '@nestjs/common';
import { TokensModule } from '../tokens/tokens.module';
import { GameClient } from './game.client';
import { RoomsController } from './rooms.controller';
import { RoomsService } from './rooms.service';

@Module({
  imports: [TokensModule],
  controllers: [RoomsController],
  providers: [RoomsService, GameClient],
})
export class RoomsModule {}
