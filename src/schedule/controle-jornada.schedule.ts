import { Prisma, TipoEstadoJornada } from '@/generated/prisma/client';
import { GeradorEscalaService } from '@/modules/gerador-escala/gerador-escala.service';
import { obterJanelaTurnoAnterior } from '@/modules/gerador-turno/anexos/janela.util';
import { PrismaService } from '@/prisma/prisma.service';
import { TYPES_NOTICES } from '@/utils/types-notices.cosnt';
import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';

@Injectable()
export class ControleJornadaScheduleService {
  private logger = new Logger(ControleJornadaScheduleService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly geradorEscala: GeradorEscalaService,
  ) {}

  /*
  @Cron('0 0 * * *', {
    name: 'desalocar-alocacao',
    timeZone: 'America/Sao_Paulo',
  })
  @Cron('0 6,14,22 * * *', {
  name: 'sweep-absences',
  timeZone: 'America/Sao_Paulo', 
  })
 @Interval(60_000)
  */

  async sweepAndRecordAbsences(): Promise<void> {
    try {
      const janela = obterJanelaTurnoAnterior();
      const resultadoEscala = await this.geradorEscala.consultarEscala(
        janela.diaOperacional,
      );

      const dataAusencia = new Date(`${janela.diaOperacional}T00:00:00.000Z`);

      await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const faltantes = await tx.usuario.findMany({
          where: {
            escala: { not: resultadoEscala.escala },
            turno: janela.turno,
            perfil: { descricao: { in: ['OPERADOR'] } },
            dispensaComoColaborador: {
              none: {
                dataInicial: { lte: janela.fim },
                dataFinal: { gte: janela.inicio },
              },
            },
            AND: [
              {
                controleJornada: {
                  none: {
                    dataRegistro: { gte: janela.inicio, lt: janela.fim },
                    estadoJornada: { not: TipoEstadoJornada.FALTA },
                  },
                },
              },
              {
                controleJornada: {
                  none: {
                    dataRegistro: dataAusencia,
                    estadoJornada: TipoEstadoJornada.FALTA,
                  },
                },
              },
            ],
          },
          select: { id: true, nome: true },
        });

        if (faltantes.length === 0) {
          this.logger.log(
            `Varredura ${janela.turno} ${janela.diaOperacional}: nenhuma ausência.`,
          );
          return;
        }

        const inseridos = await tx.controleJornada.createMany({
          data: faltantes.map((u) => ({
            usuarioId: u.id,
            dataRegistro: dataAusencia,
            estadoJornada: TipoEstadoJornada.FALTA,
          })),
          skipDuplicates: true,
        });

        this.logger.log(
          `Varredura ${janela.turno} ${janela.diaOperacional} ` +
            `(escala ${resultadoEscala.escala}): ` +
            `${faltantes.length} candidato(s), ${inseridos.count} falta(s) lançada(s).`,
        );
      });
    } catch (error) {
      this.logger.error(TYPES_NOTICES.SERVICE_FAILURE, error);
      throw error;
    }
  }
}
