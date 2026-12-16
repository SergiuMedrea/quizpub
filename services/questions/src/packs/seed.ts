import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, IsNull } from 'typeorm';
import { Pack } from './pack.entity';
import { Question } from './question.entity';

interface SeedQuestion {
  text: string;
  options: string[];
  correctIndex: number;
}

const SEED_PACK = {
  name: 'General knowledge',
  description: 'Built-in starter pack: a bit of everything',
  category: 'general',
};

const SEED_QUESTIONS: SeedQuestion[] = [
  { text: 'Which planet is known as the Red Planet?', options: ['Venus', 'Mars', 'Jupiter', 'Mercury'], correctIndex: 1 },
  { text: 'What is the capital city of Romania?', options: ['Cluj-Napoca', 'Iasi', 'Bucharest', 'Timisoara'], correctIndex: 2 },
  { text: 'How many sides does a hexagon have?', options: ['5', '6', '7', '8'], correctIndex: 1 },
  { text: 'What is the chemical symbol for gold?', options: ['Ag', 'Go', 'Gd', 'Au'], correctIndex: 3 },
  { text: 'Which ocean is the largest?', options: ['Atlantic', 'Indian', 'Pacific', 'Arctic'], correctIndex: 2 },
  { text: 'Who painted the Mona Lisa?', options: ['Leonardo da Vinci', 'Michelangelo', 'Raphael', 'Botticelli'], correctIndex: 0 },
  { text: 'What is the boiling point of water at sea level, in degrees Celsius?', options: ['90', '100', '110', '120'], correctIndex: 1 },
  { text: 'Which river flows through Cluj-Napoca?', options: ['Somesul Mic', 'Mures', 'Olt', 'Danube'], correctIndex: 0 },
  { text: 'In computing, what does HTTP stand for?', options: ['HyperText Transfer Protocol', 'High Transfer Text Protocol', 'Host Text Transport Process', 'HyperText Transport Program'], correctIndex: 0 },
  { text: 'Which gas do plants absorb from the air for photosynthesis?', options: ['Oxygen', 'Nitrogen', 'Carbon dioxide', 'Hydrogen'], correctIndex: 2 },
  { text: 'How many minutes are in a full day?', options: ['1,440', '1,240', '2,400', '960'], correctIndex: 0 },
  { text: 'Which is the smallest prime number?', options: ['0', '1', '2', '3'], correctIndex: 2 },
];

/**
 * Inserts the built-in "General knowledge" pack the first time the service starts
 * on an empty database, so there is always something to play. Runs in a transaction,
 * so a crash halfway leaves no half-filled pack behind.
 */
@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const existing = await manager.countBy(Pack, { ownerId: IsNull() });
      if (existing > 0) return;

      const pack = await manager.save(manager.create(Pack, { ...SEED_PACK, ownerId: null }));
      await manager.save(
        SEED_QUESTIONS.map((q, position) => manager.create(Question, { ...q, packId: pack.id, position, timeLimitSeconds: 20 })),
      );
      this.logger.log(`Seeded pack "${pack.name}" with ${SEED_QUESTIONS.length} questions`);
    });
  }
}
