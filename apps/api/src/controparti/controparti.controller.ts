import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { controparteSchema, controparteUpdateSchema, puoAccedere, type ControparteInput } from '@suite/shared';
import { Accesso, CurrentUser, type SessionUser } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { ContropartiService } from './controparti.service';

@Controller('controparti')
@Accesso('controparti')
export class ContropartiController {
  constructor(private readonly service: ContropartiService) {}

  @Get()
  list(@CurrentUser() user: SessionUser, @Query('q') q?: string, @Query('tipo') tipo?: string) {
    return this.service.list(user.aziendaId, { q, tipo });
  }

  @Get(':id')
  get(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.get(user.aziendaId, id);
  }

  @Post()
  create(@CurrentUser() user: SessionUser, @Body(new ZodPipe(controparteSchema)) body: ControparteInput) {
    this.verificaRecapitiSolleciti(user, body);
    return this.service.create(user.aziendaId, body);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: SessionUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(controparteUpdateSchema)) body: Partial<ControparteInput>,
  ) {
    this.verificaRecapitiSolleciti(user, body);
    return this.service.update(user.aziendaId, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: SessionUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(user.aziendaId, id);
  }

  private verificaRecapitiSolleciti(user: SessionUser, body: Partial<ControparteInput>) {
    const modificaSolleciti = body.sollecitiAutomatici !== undefined || body.email !== undefined || body.pec !== undefined;
    if (modificaSolleciti && !puoAccedere(user.ruolo, 'finanza')) {
      throw new ForbiddenException('La gestione dei recapiti email, PEC e dei solleciti richiede l’accesso a Finanza');
    }
  }
}
