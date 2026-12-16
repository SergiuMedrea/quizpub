import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OutboxModule } from '../outbox/outbox.module';
import { Player } from './player.entity';
import { QuestionsClient } from './questions.client';
import { RoomTimers } from './room-timers.service';
import { Room } from './room.entity';
import { RoomsController } from './rooms.controller';
import { RoomsService } from './rooms.service';
import { Round } from './round.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Room, Player, Round]), OutboxModule],
  controllers: [RoomsController],
  providers: [RoomsService, RoomTimers, QuestionsClient],
})
export class RoomsModule {}
