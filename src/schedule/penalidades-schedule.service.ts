/*
  @Interval(60_000)
*/
import { SituacaoPenalidade } from '@/generated/prisma/enums';
import { PrismaService } from '@/prisma/prisma.service';
import { TYPES_NOTICES } from '@/utils/types-notices.cosnt';
import { Injectable, Logger } from '@nestjs/common';
import { Cron, Interval } from '@nestjs/schedule';

@Injectable()
export class PenalidadesScheduleService {
  private logger = new Logger(PenalidadesScheduleService.name);
  private executando = false;

  constructor(private readonly prisma: PrismaService) {}

  private limitesDoDia(agora: Date): { inicioHoje: Date; inicioAmanha: Date } {
    const inicioHoje = new Date(
      Date.UTC(
        agora.getUTCFullYear(),
        agora.getUTCMonth(),
        agora.getUTCDate(),
        0,
        0,
        0,
        0,
      ),
    );

    const inicioAmanha = new Date(inicioHoje);
    inicioAmanha.setUTCDate(inicioAmanha.getUTCDate() + 1);

    return { inicioHoje, inicioAmanha };
  }

  @Cron('5 6,14,22 * * *', {
    name: 'rotacao-estado-ativo',
    timeZone: 'America/Sao_Paulo',
    waitForCompletion: true,
  })
  async updateSituationPenalty(): Promise<void> {
    if (this.executando) return;
    this.executando = true;

    try {
      const { inicioHoje, inicioAmanha } = this.limitesDoDia(new Date());

      const { finalizadas, iniciadas } = await this.prisma.$transaction(
        async (tx) => {
          const finalizadas = await tx.penalidade.updateMany({
            where: {
              situacaoPenalidade: {
                in: [SituacaoPenalidade.PENDENTE, SituacaoPenalidade.EXECUCAO],
              },
              dataFinal: { lt: inicioHoje },
              status: true,
            },
            data: { situacaoPenalidade: SituacaoPenalidade.FINALIZADA },
          });

          const iniciadas = await tx.penalidade.updateMany({
            where: {
              situacaoPenalidade: SituacaoPenalidade.PENDENTE,
              dataInicial: { lt: inicioAmanha },
              dataFinal: { gte: inicioHoje },
              status: true,
            },
            data: { situacaoPenalidade: SituacaoPenalidade.EXECUCAO },
          });

          return {
            finalizadas: finalizadas.count,
            iniciadas: iniciadas.count,
          };
        },
        { timeout: 30_000 },
      );

      if (finalizadas > 0) {
        this.logger.log(
          `[PENALIDADE_SCHEDULE] ${finalizadas} penalidade(s) finalizada(s).`,
        );
      }

      if (iniciadas > 0) {
        this.logger.log(
          `[PENALIDADE_SCHEDULE] ${iniciadas} penalidade(s) entrou(em) em execução.`,
        );
      }
    } catch (error) {
      this.logger.error(
        `${TYPES_NOTICES.SCHEDULE_FAILURE} - updateSituationPenalty()`,
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.executando = false;
    }
  }
}
