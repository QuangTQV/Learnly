import { Body, Controller, Delete, Get, Param, ParseIntPipe, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  credentialSchema, tutorAreasSchema, tutorAvailabilitySchema, tutorProfileSchema, tutorSearchSchema, tutorSubjectsSchema,
} from '@learnly/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser, Public, Roles } from '../../common/auth';
import { ZodPipe } from '../../common/zod';
import { TutorProfileService } from './tutor-profile.service';
import { TutorPublicService } from './tutor-public.service';

@Controller('tutors')
export class TutorsPublicController {
  constructor(private readonly tutors: TutorPublicService) {}

  @Public()
  @Get()
  search(@Query(new ZodPipe(tutorSearchSchema)) query: z.infer<typeof tutorSearchSchema>) {
    return this.tutors.search(query);
  }

  @Public()
  @Get('sitemap')
  sitemap() { return this.tutors.sitemap(); }

  @Public()
  @Get('by-slug/:slug')
  profile(@Param('slug') slug: string, @CurrentUser() user?: AuthUser) {
    return this.tutors.profile(slug, user?.id);
  }

  @Get(':id/free-slots')
  freeSlots(@Param('id', ParseUUIDPipe) id: string, @Query('duration', ParseIntPipe) duration: number) {
    return this.tutors.freeSlots(id, Math.min(Math.max(duration, 45), 240));
  }
}

@Roles('TUTOR')
@Controller('tutor/me')
export class TutorMeController {
  constructor(private readonly profile: TutorProfileService) {}

  @Get()
  me(@CurrentUser() user: AuthUser) { return this.profile.me(user.id); }

  @Put()
  update(@CurrentUser() user: AuthUser, @Body(new ZodPipe(tutorProfileSchema)) body: z.infer<typeof tutorProfileSchema>) {
    return this.profile.updateProfile(user.id, body);
  }

  @Put('subjects')
  subjects(@CurrentUser() user: AuthUser, @Body(new ZodPipe(tutorSubjectsSchema)) body: z.infer<typeof tutorSubjectsSchema>) {
    return this.profile.updateSubjects(user.id, body);
  }

  @Put('availability')
  availability(@CurrentUser() user: AuthUser, @Body(new ZodPipe(tutorAvailabilitySchema)) body: z.infer<typeof tutorAvailabilitySchema>) {
    return this.profile.updateAvailability(user.id, body);
  }

  @Put('areas')
  areas(@CurrentUser() user: AuthUser, @Body(new ZodPipe(tutorAreasSchema)) body: z.infer<typeof tutorAreasSchema>) {
    return this.profile.updateAreas(user.id, body);
  }

  @Post('credentials')
  addCredential(@CurrentUser() user: AuthUser, @Body(new ZodPipe(credentialSchema)) body: z.infer<typeof credentialSchema>) {
    return this.profile.addCredential(user.id, body);
  }

  @Delete('credentials/:id')
  deleteCredential(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.profile.deleteCredential(user.id, id);
  }

  @Post('submit')
  submit(@CurrentUser() user: AuthUser) { return this.profile.submit(user); }
}
