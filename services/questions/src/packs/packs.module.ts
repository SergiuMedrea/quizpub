import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AnswersController } from './answers.controller';
import { Pack } from './pack.entity';
import { PacksController } from './packs.controller';
import { PacksService } from './packs.service';
import { Question } from './question.entity';
import { SeedService } from './seed';

@Module({
  imports: [TypeOrmModule.forFeature([Pack, Question])],
  controllers: [PacksController, AnswersController],
  providers: [PacksService, SeedService],
})
export class PacksModule {}
