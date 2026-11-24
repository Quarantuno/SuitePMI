import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { attivitaTeamQuerySchema, invitoTeamSchema, ruoloTeamSchema, type AttivitaTeamQuery, type InvitoTeamInput } from '@suite/shared';
import { Accesso, CurrentUser, type SessionUser } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { TeamService } from './team.service';

@Controller('team')
@Accesso('gestioneTeam')
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @Get('membri')
  @Accesso('team')
  @Header('Cache-Control', 'private, no-store')
  membri(@CurrentUser() user: SessionUser) {
    return this.team.membri(user);
  }

  @Patch('membri/:id')
  @HttpCode(204)
  assegnaRuolo(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(ruoloTeamSchema)) body: Pick<InvitoTeamInput, 'ruolo'>,
  ) {
    return this.team.assegnaRuolo(user, id, body.ruolo);
  }

  @Delete('membri/:id')
  @HttpCode(204)
  rimuoviMembro(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.team.rimuoviMembro(user, id);
  }

  @Get('attivita')
  @Header('Cache-Control', 'private, no-store')
  attivita(@CurrentUser() user: SessionUser, @Query(new ZodPipe(attivitaTeamQuerySchema)) query: AttivitaTeamQuery) {
    return this.team.attivita(user, query.prima);
  }

  @Get('inviti')
  @Header('Cache-Control', 'private, no-store')
  inviti(@CurrentUser() user: SessionUser) {
    return this.team.inviti(user);
  }

  @Post('inviti')
  @Header('Cache-Control', 'private, no-store')
  creaInvito(@CurrentUser() user: SessionUser, @Body(new ZodPipe(invitoTeamSchema)) body: InvitoTeamInput) {
    return this.team.creaInvito(user, body);
  }

  @Delete('inviti/:id')
  @HttpCode(204)
  revocaInvito(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.team.revocaInvito(user, id);
  }
}
