import { Module } from '@nestjs/common';
import { EngagementsModule } from '../engagements/engagements.module';
import { MatchingModule } from '../matching/matching.module';
import { MessagingModule } from '../messaging/messaging.module';
import { ClassroomModule } from '../classroom/classroom.module';
import { JobsService } from './jobs.service';

@Module({ imports: [EngagementsModule, MatchingModule, MessagingModule, ClassroomModule], providers: [JobsService], exports: [JobsService] })
export class JobsModule {}
