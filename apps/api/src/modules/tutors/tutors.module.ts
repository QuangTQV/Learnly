import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { TutorProfileService } from './tutor-profile.service';
import { TutorPublicService } from './tutor-public.service';
import { TutorMeController, TutorsPublicController } from './tutors.controller';

@Module({
  imports: [CatalogModule],
  controllers: [TutorsPublicController, TutorMeController],
  providers: [TutorProfileService, TutorPublicService],
  exports: [TutorProfileService, TutorPublicService],
})
export class TutorsModule {}
