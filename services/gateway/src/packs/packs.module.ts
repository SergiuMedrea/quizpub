import { Module } from '@nestjs/common';
import { PacksController } from './packs.controller';
import { QuestionsClient } from './questions.client';

@Module({
  controllers: [PacksController],
  providers: [QuestionsClient],
})
export class PacksModule {}
