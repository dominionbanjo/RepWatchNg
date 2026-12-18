import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import {
  createOfficialActivitySchema,
  createPublicLocationSchema,
  type CreateOfficialActivityBody,
  type CreatePublicLocationBody,
} from "@repwatch/shared";
import { CurrentUser, Public, RequirePermissions } from "../identity/decorators";
import type { AuthPrincipal } from "../identity/identity.types";
import { ZodBodyPipe } from "../identity/zod-body.pipe";
import { PeopleService } from "./people.service";

/**
 * Stage 8 officials reads. The directory moved here from the Stage 5 public
 * directory controller and now carries level, constituency, status
 * (current or former), party and appointed or elected filters alongside
 * the original tier, state and kind filters. Responses keep the Stage 5
 * bare-array shape for the directory and add fields to the profile.
 */
@Controller()
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  @Get("officials")
  @Public()
  officials(
    @Query("kind") kind?: string,
    @Query("tier") tier?: string,
    @Query("level") level?: string,
    @Query("state") state?: string,
    @Query("constituency") constituency?: string,
    @Query("status") status?: string,
    @Query("current") current?: string,
    @Query("party") party?: string,
    @Query("appointment") appointment?: string,
    @Query("q") q?: string,
  ) {
    return this.people.listOfficials({
      kind,
      tier,
      level,
      state,
      constituency,
      status,
      current,
      party,
      appointment,
      q,
    });
  }

  @Get("officials/:slug")
  @Public()
  officialBySlug(@Param("slug") slug: string) {
    return this.people.officialBySlug(slug);
  }

  @Get("officials/:slug/activities")
  @Public()
  officialActivities(@Param("slug") slug: string, @Query("limit") limit?: string) {
    return this.people.officialActivities(slug, limit);
  }
}

/**
 * Admin writes for public locations and publicly documented activities.
 * Both bodies use the strict shared schemas, so private fields (residential
 * address, home coordinates, private phone, real-time whereabouts) are
 * rejected by validation and have no column to land in.
 */
@Controller("admin/officials")
export class PeopleAdminController {
  constructor(private readonly people: PeopleService) {}

  @Post(":id/locations")
  @RequirePermissions(["records:manage_platform"])
  createLocation(
    @CurrentUser() user: AuthPrincipal,
    @Param("id") id: string,
    @Body(new ZodBodyPipe(createPublicLocationSchema)) body: CreatePublicLocationBody,
  ) {
    return this.people.createPublicLocation(id, body, user);
  }

  @Post(":id/activities")
  @RequirePermissions(["records:manage_platform"])
  createActivity(
    @CurrentUser() user: AuthPrincipal,
    @Param("id") id: string,
    @Body(new ZodBodyPipe(createOfficialActivitySchema)) body: CreateOfficialActivityBody,
  ) {
    return this.people.createOfficialActivity(id, body, user);
  }
}
