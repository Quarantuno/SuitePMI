import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import {
  aggiornaAttivitaCommessaSchema,
  aggiornaCommessaSchema,
  attivitaCommessaSchema,
  collegamentoCommessaSchema,
  commessaSchema,
  costoCommessaSchema,
  puoAccedere,
  type AggiornaAttivitaCommessaInput,
  type AggiornaCommessaInput,
  type AttivitaCommessaInput,
  type CollegamentoCommessaInput,
  type CommessaInput,
  type CostoCommessaInput,
} from '@suite/shared';
import { Accesso, CurrentUser, type SessionUser } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { CommesseService } from './commesse.service';

@Controller('commesse')
@Accesso('commerciale')
export class CommesseController {
  constructor(private readonly service: CommesseService) {}

  @Get()
  list(@CurrentUser() user: SessionUser) {
    return this.service.list(user.aziendaId);
  }

  @Post()
  create(@CurrentUser() user: SessionUser, @Body(new ZodPipe(commessaSchema)) input: CommessaInput) {
    return this.service.create(user.aziendaId, input);
  }

  @Patch(':id')
  @HttpCode(204)
  aggiorna(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(aggiornaCommessaSchema)) input: AggiornaCommessaInput,
  ) {
    return this.service.aggiorna(user.aziendaId, id, input);
  }

  @Get(':id/fatture')
  fatture(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.documenti(user.aziendaId, id, puoAccedere(user.ruolo, 'finanza'));
  }

  @Get(':id/attivita')
  attivita(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.attivita(user.aziendaId, id);
  }

  @Post(':id/attivita')
  creaAttivita(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(attivitaCommessaSchema)) input: AttivitaCommessaInput,
  ) {
    return this.service.creaAttivita(user.aziendaId, id, input);
  }

  @Patch(':id/attivita/:attivitaId')
  aggiornaAttivita(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attivitaId', ParseUUIDPipe) attivitaId: string,
    @Body(new ZodPipe(aggiornaAttivitaCommessaSchema)) input: AggiornaAttivitaCommessaInput,
  ) {
    return this.service.aggiornaAttivita(user.aziendaId, id, attivitaId, input);
  }

  @Delete(':id/attivita/:attivitaId')
  @HttpCode(204)
  eliminaAttivita(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attivitaId', ParseUUIDPipe) attivitaId: string,
  ) {
    return this.service.eliminaAttivita(user.aziendaId, id, attivitaId);
  }

  @Get(':id/costi')
  costi(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.costi(user.aziendaId, id);
  }

  @Post(':id/costi')
  aggiungiCosto(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(costoCommessaSchema)) input: CostoCommessaInput,
  ) {
    return this.service.aggiungiCosto(user.aziendaId, id, input);
  }

  @Delete(':id/costi/:costoId')
  @HttpCode(204)
  eliminaCosto(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('costoId', ParseUUIDPipe) costoId: string,
  ) {
    return this.service.eliminaCosto(user.aziendaId, id, costoId);
  }

  @Patch(':commessaId/fatture/:id')
  @HttpCode(204)
  collega(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('commessaId', ParseUUIDPipe) commessaId: string,
    @Body(new ZodPipe(collegamentoCommessaSchema)) input: CollegamentoCommessaInput,
  ) {
    if (!puoAccedere(user.ruolo, 'finanza')) {
      throw new ForbiddenException('Il collegamento delle fatture richiede l’accesso a Finanza');
    }
    return this.service.collega(user.aziendaId, id, commessaId, input.collegata);
  }
}
