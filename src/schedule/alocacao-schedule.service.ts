/*
 @Interval(60_000)
  */

import {
  CondicaoAlocacao,
  Prisma,
  SituacaoAlocacao,
  SituacaoDispensa,
  SituacaoPenalidade,
  TipoPenalidade,
} from '@/generated/prisma/client';
import { GeradorEscalaService } from '@/modules/gerador-escala/gerador-escala.service';
import { PrismaService } from '@/prisma/prisma.service';
import { TYPES_NOTICES } from '@/utils/types-notices.cosnt';
import { Injectable, Logger } from '@nestjs/common';
import { Cron, Interval } from '@nestjs/schedule';

@Injectable()
export class AlocacaoScheduleService {
  private logger = new Logger(AlocacaoScheduleService.name);
  private executando = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly geradorEscala: GeradorEscalaService,
  ) {}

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

  @Cron('0 6,14,22 * * *', {
    name: 'sweep-absences',
    timeZone: 'America/Sao_Paulo',
  })
  async sincronizarAlocacoes(): Promise<void> {
    if (this.executando) return;
    this.executando = true;

    try {
      const agora = new Date();
      const { inicioHoje, inicioAmanha } = this.limitesDoDia(agora);
      const escalaAtual = await this.geradorEscala.consultarEscala();

      const resumo = await this.prisma.$transaction(
        async (tx: Prisma.TransactionClient) => {
          const alocacoes = await tx.alocacaoOperacional.findMany({
            where: {
              status: true,
              situacao: {
                in: [
                  SituacaoAlocacao.ALOCADO,
                  SituacaoAlocacao.DISPONIVEL,
                  SituacaoAlocacao.INDISPONIVEL,
                ],
              },
            },
            select: {
              id: true,
              tagAtivoId: true,
              turno: true,
              gestorId: true,
              operadorId: true,
              situacao: true,
              condicao: true,
              operador: {
                select: {
                  id: true,
                  escala: true,
                  dispensaComoColaborador: {
                    where: {
                      status: true,
                      situacaoDispensa: {
                        in: [
                          SituacaoDispensa.PENDENTE,
                          SituacaoDispensa.EXECUCAO,
                        ],
                      },
                      dataInicial: { lt: inicioAmanha },
                      dataFinal: { gte: inicioHoje },
                    },
                    select: { id: true },
                  },
                  penalidadeComoColaborador: {
                    where: {
                      status: true,
                      situacaoPenalidade: {
                        in: [
                          SituacaoPenalidade.PENDENTE,
                          SituacaoPenalidade.EXECUCAO,
                        ],
                      },
                      tipoPenalidade: TipoPenalidade.SUSPENSAO,
                      dataInicial: { lt: inicioAmanha },
                      dataFinal: { gte: inicioHoje },
                    },
                    select: { id: true },
                  },
                },
              },
            },
          });

          type Lida = (typeof alocacoes)[number];

          const paraDispensar: Lida[] = [];
          const paraRecusar: Lida[] = [];
          let mantidasIndisponivel = 0;
          let mantidasDisponivel = 0;
          let mantidasFolga = 0;
          let mantidasSemEvento = 0;

          for (const a of alocacoes) {
            if (a.situacao === SituacaoAlocacao.INDISPONIVEL) {
              mantidasIndisponivel += 1;
              continue;
            }

            if (a.situacao === SituacaoAlocacao.DISPONIVEL) {
              mantidasDisponivel += 1;
              continue;
            }

            if (!a.operador) {
              paraRecusar.push(a);
              continue;
            }

            if (a.operador.escala !== escalaAtual.escala) {
              mantidasFolga += 1;
              continue;
            }

            const temBloqueio =
              a.operador.dispensaComoColaborador.length > 0 ||
              a.operador.penalidadeComoColaborador.length > 0;

            if (temBloqueio) {
              paraDispensar.push(a);
              continue;
            }

            // 6. Operador recusou a alocação
            if (a.condicao === CondicaoAlocacao.RECUSADO) {
              paraRecusar.push(a);
              continue;
            }

            mantidasSemEvento += 1;
          }

          let dispensadasCount = 0;
          let indisponivelCount = 0;

          if (paraDispensar.length > 0) {
            dispensadasCount = (
              await tx.alocacaoOperacional.updateMany({
                where: { id: { in: paraDispensar.map((a) => a.id) } },
                data: {
                  situacao: SituacaoAlocacao.FINALIZADO,
                  condicao: CondicaoAlocacao.DISPENSADO,
                  finalizadoEm: agora,
                },
              })
            ).count;

            indisponivelCount = await this.criarNovas(
              tx,
              paraDispensar,
              SituacaoAlocacao.INDISPONIVEL,
              CondicaoAlocacao.INDISPONIBILIDADE,
              true,
            );
          }

          let recusadasCount = 0;
          let disponivelCount = 0;

          if (paraRecusar.length > 0) {
            recusadasCount = (
              await tx.alocacaoOperacional.updateMany({
                where: { id: { in: paraRecusar.map((a) => a.id) } },
                data: {
                  situacao: SituacaoAlocacao.FINALIZADO,
                  condicao: CondicaoAlocacao.RECUSADO,
                  finalizadoEm: agora,
                },
              })
            ).count;

            disponivelCount = await this.criarNovas(
              tx,
              paraRecusar,
              SituacaoAlocacao.DISPONIVEL,
              CondicaoAlocacao.AGUARDANDO,
              false,
            );
          }

          return {
            escala: escalaAtual.escala,
            lidas: alocacoes.length,
            dispensadasCount,
            indisponivelCount,
            recusadasCount,
            disponivelCount,
            mantidasIndisponivel,
            mantidasDisponivel,
            mantidasFolga,
            mantidasSemEvento,
          };
        },
        { timeout: 30_000 },
      );

      if (
        resumo.dispensadasCount > 0 ||
        resumo.recusadasCount > 0 ||
        resumo.indisponivelCount > 0 ||
        resumo.disponivelCount > 0
      ) {
        this.logger.log(
          `[ALOCACAO_SYNC] escala=${resumo.escala} lidas=${resumo.lidas} ` +
            `| dispensadas=${resumo.dispensadasCount} ` +
            `recusadas=${resumo.recusadasCount} ` +
            `novasIndisponivel=${resumo.indisponivelCount} ` +
            `novasDisponivel=${resumo.disponivelCount} ` +
            `| mantidas: indisp=${resumo.mantidasIndisponivel} ` +
            `disp=${resumo.mantidasDisponivel} ` +
            `folga=${resumo.mantidasFolga} ` +
            `semEvento=${resumo.mantidasSemEvento}`,
        );
      }
    } catch (error) {
      this.logger.error(
        `${TYPES_NOTICES.SERVICE_FAILURE} - sincronizarAlocacoes()`,
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.executando = false;
    }
  }

  private async criarNovas(
    tx: Prisma.TransactionClient,
    liberadas: Array<{
      tagAtivoId: string;
      turno: string;
      gestorId: string | null;
      operadorId: string | null;
    }>,
    situacao: SituacaoAlocacao,
    condicao: CondicaoAlocacao,
    manterOperador: boolean,
  ): Promise<number> {
    // dedupe dentro do próprio lote
    const unicas = new Map<string, (typeof liberadas)[number]>();
    for (const a of liberadas) {
      const k = `${a.tagAtivoId}|${a.turno}`;
      if (!unicas.has(k)) unicas.set(k, a);
    }

    const candidatas = [...unicas.values()];

    const existentes = await tx.alocacaoOperacional.findMany({
      where: {
        status: true,
        situacao: {
          in: [
            SituacaoAlocacao.DISPONIVEL,
            SituacaoAlocacao.INDISPONIVEL,
            SituacaoAlocacao.ALOCADO,
          ],
        },
        tagAtivoId: { in: candidatas.map((a) => a.tagAtivoId) },
      },
      select: { tagAtivoId: true, turno: true },
    });

    const ocupados = new Set(
      existentes.map((e) => `${e.tagAtivoId}|${e.turno}`),
    );

    const criar = candidatas.filter(
      (a) => !ocupados.has(`${a.tagAtivoId}|${a.turno}`),
    );

    if (criar.length === 0) return 0;

    const resultado = await tx.alocacaoOperacional.createMany({
      data: criar.map((a) => ({
        tagAtivoId: a.tagAtivoId,
        turno: a.turno as never,
        gestorId: a.gestorId,
        operadorId: manterOperador ? a.operadorId : null,
        situacao,
        condicao,
        alocadoEm: null,
        finalizadoEm: null,
        status: true,
      })),
    });

    return resultado.count;
  }

  async indisponibilizarPorGestor(
    alocacaoId: string,
    gestorId: string,
  ): Promise<void> {
    const agora = new Date();

    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const atual = await tx.alocacaoOperacional.findUnique({
        where: { id: alocacaoId },
        select: { id: true, tagAtivoId: true, turno: true, situacao: true },
      });

      if (!atual || atual.situacao === SituacaoAlocacao.FINALIZADO) return;

      await tx.alocacaoOperacional.update({
        where: { id: alocacaoId },
        data: {
          situacao: SituacaoAlocacao.FINALIZADO,
          finalizadoEm: agora,
        },
      });

      await tx.alocacaoOperacional.create({
        data: {
          tagAtivoId: atual.tagAtivoId,
          turno: atual.turno,
          gestorId,
          situacao: SituacaoAlocacao.INDISPONIVEL,
          condicao: CondicaoAlocacao.INDISPONIBILIDADE,
          operadorId: null,
          status: true,
        },
      });
    });
  }

  async disponibilizarPorGestor(alocacaoId: string): Promise<void> {
    const atual = await this.prisma.alocacaoOperacional.findUnique({
      where: { id: alocacaoId },
      select: { id: true, situacao: true },
    });

    if (!atual || atual.situacao !== SituacaoAlocacao.INDISPONIVEL) return;

    await this.prisma.alocacaoOperacional.update({
      where: { id: alocacaoId },
      data: {
        situacao: SituacaoAlocacao.DISPONIVEL,
        condicao: CondicaoAlocacao.AGUARDANDO,
      },
    });
  }
}
