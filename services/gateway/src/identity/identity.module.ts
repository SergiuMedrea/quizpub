import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TokensModule } from '../tokens/tokens.module';
import { IdentityController } from './identity.controller';
import { IdentityService } from './identity.service';
import { RefreshToken } from './refresh-token.entity';
import { User } from './user.entity';

@Module({
  imports: [TypeOrmModule.forFeature([User, RefreshToken]), TokensModule],
  controllers: [IdentityController],
  providers: [IdentityService],
})
export class IdentityModule {}
