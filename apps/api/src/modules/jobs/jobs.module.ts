import { Module } from '@nestjs/common';
import { EngagementsModule } from '../engagements/engagements.module';
import { MatchingModule } from '../matching/matching.module';
import { JobsService } from './jobs.service';

@Module({ imports: [EngagementsModule, MatchingModule], providers: [JobsService], exports: [JobsService] })
export class JobsModule {}
