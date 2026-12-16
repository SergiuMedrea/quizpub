import { ServiceName } from '@quizpub/contracts';
import { bootstrapService } from '@quizpub/nest-common';
import { AppModule } from './app.module';

void bootstrapService(ServiceName.Questions, AppModule);
