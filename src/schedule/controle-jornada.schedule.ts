/*
 @Interval(60_000)
*/

import {
  Prisma,
  SituacaoDispensa,
  TipoEstadoJornada,
} from '@/generated/prisma/client';
import { GeradorEscalaService } from '@/modules/gerador-escala/gerador-escala.service';
import { obterJanelaTurnoAnterior } from '@/modules/gerador-turno/anexos/janela.util';
import { PrismaService } from '@/prisma/prisma.service';
import { TYPES_NOTICES } from '@/utils/types-notices.cosnt';
import { Injectable, Logger } from '@nestjs/common';
import { Cron, Interval } from '@nestjs/schedule';

@Injectable()
export class ControleJornadaScheduleService {
  private logger = new Logger(ControleJornadaScheduleService.name);
  private executando = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly geradorEscala: GeradorEscalaService,
  ) {}

  @Cron('0 6,14,22 * * *', {
    name: 'sweep-absences',
    timeZone: 'America/Sao_Paulo',
  })
  async sweepAndRecordAbsences(): Promise<void> {
    if (this.executando) return;
    this.executando = true;

    try {
      const janela = obterJanelaTurnoAnterior();

      const { escala: escalaDeFolga } =
        await this.geradorEscala.consultarEscala(janela.diaOperacional);

      const resumo = await this.prisma.$transaction(
        async (tx: Prisma.TransactionClient) => {
          const faltantes = await tx.usuario.findMany({
            where: {
              status: true,
              dataDesligamento: null,
              turno: janela.turno,
              escala: { not: escalaDeFolga },
              perfil: {
                descricao: { contains: 'OPER', mode: 'insensitive' },
              },
              dispensaComoColaborador: {
                none: {
                  status: true,
                  situacaoDispensa: {
                    not: SituacaoDispensa.CANCELADA,
                  },
                  dataInicial: { lte: janela.fim },
                  dataFinal: { gte: janela.inicio },
                },
              },
              AND: [
                {
                  controleJornada: {
                    none: {
                      status: true,
                      dataRegistro: { gte: janela.inicio, lt: janela.fim },
                      estadoJornada: { not: TipoEstadoJornada.FALTA },
                    },
                  },
                },
                {
                  controleJornada: {
                    none: {
                      status: true,
                      dataRegistro: { gte: janela.inicio, lt: janela.fim },
                      estadoJornada: TipoEstadoJornada.FALTA,
                    },
                  },
                },
              ],
            },
            select: { id: true },
          });

          if (faltantes.length === 0) {
            return {
              turno: janela.turno,
              dia: janela.diaOperacional,
              escalaDeFolga,
              candidatos: 0,
              inseridos: 0,
            };
          }

          const inseridos = await tx.controleJornada.createMany({
            data: faltantes.map((u) => ({
              usuarioId: u.id,
              dataRegistro: janela.inicio,
              estadoJornada: TipoEstadoJornada.FALTA,
            })),
          });

          return {
            turno: janela.turno,
            dia: janela.diaOperacional,
            escalaDeFolga,
            candidatos: faltantes.length,
            inseridos: inseridos.count,
          };
        },
        { timeout: 30_000 },
      );

      if (resumo.inseridos > 0) {
        this.logger.log(
          `[JORNADA_SWEEP] ${resumo.dia} ${resumo.turno} ` +
            `(folga escala ${resumo.escalaDeFolga}): ` +
            `${resumo.candidatos} candidato(s), ` +
            `${resumo.inseridos} falta(s) lançada(s).`,
        );
      }
    } catch (error) {
      this.logger.error(
        `${TYPES_NOTICES.SERVICE_FAILURE} - sweepAndRecordAbsences()`,
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.executando = false;
    }
  }
}
