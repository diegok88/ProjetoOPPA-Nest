/*
  @Interval(60_000)
  */

import { SituacaoDispensa } from '@/generated/prisma/enums';
import { PrismaService } from '@/prisma/prisma.service';
import { TYPES_NOTICES } from '@/utils/types-notices.cosnt';
import { Injectable, Logger } from '@nestjs/common';
import { Cron, Interval } from '@nestjs/schedule';

@Injectable()
export class DispensasScheduleService {
  private logger = new Logger(DispensasScheduleService.name);
  private executando = false;

  constructor(private readonly prisma: PrismaService) {}

  private limitesDoDia(agora: Date): {
    inicioHoje: Date;
    inicioAmanha: Date;
  } {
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

  @Cron('0 0 * * *', {
    name: 'finalizar-dispensas',
    timeZone: 'America/Sao_Paulo',
  })
  async updateSituationDismissal(): Promise<void> {
    if (this.executando) return;
    this.executando = true;

    try {
      const { inicioHoje, inicioAmanha } = this.limitesDoDia(new Date());

      const { finalizadas, iniciadas } = await this.prisma.$transaction(
        async (tx) => {
          const finalizadas = await tx.dispensa.updateMany({
            where: {
              situacaoDispensa: {
                in: [SituacaoDispensa.PENDENTE, SituacaoDispensa.EXECUCAO],
              },
              dataFinal: { lt: inicioHoje },
              status: true,
            },
            data: { situacaoDispensa: SituacaoDispensa.FINALIZADA },
          });

          const iniciadas = await tx.dispensa.updateMany({
            where: {
              situacaoDispensa: SituacaoDispensa.PENDENTE,
              dataInicial: { lt: inicioAmanha },
              dataFinal: { gte: inicioHoje },
              status: true,
            },
            data: { situacaoDispensa: SituacaoDispensa.EXECUCAO },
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
          `[DISPENSA_SCHEDULE] ${finalizadas} dispensa(s) finalizada(s).`,
        );
      }

      if (iniciadas > 0) {
        this.logger.log(
          `[DISPENSA_SCHEDULE] ${iniciadas} dispensa(s) entrou(em) em execução.`,
        );
      }
    } catch (error) {
      this.logger.error(
        `${TYPES_NOTICES.SCHEDULE_FAILURE} - updateSituationDismissal()`,
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.executando = false;
    }
  }
}
