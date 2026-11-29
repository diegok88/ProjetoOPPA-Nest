/*
    @Cron('0 0 * * *', {
      name: 'desalocar-alocacao',
      timeZone: 'America/Sao_Paulo',
    })
  @Cron('0 6,14,22 * * *', {
    name: 'rotacao-estado-ativo',
    timeZone: 'America/Sao_Paulo',
  })
    @Interval(60_000)
    */

/*
  Cada execução: inativa os estados com status=true e cria um novo sobre cada um.

  PRODUÇÃO — troque o @Interval por:
  @Cron('5 6,14,22 * * *', {
    name: 'rotacao-estado-ativo',
    timeZone: 'America/Sao_Paulo',
  })
*/

/*
  PRODUÇÃO — rotação nos horários oficiais de troca de turno.

  TESTE — para validar sem esperar 06:00/14:00/22:00, chame forcarRotacao()
  por um endpoint temporário. Grava duração parcial: remova depois.
*/

import {
  CondicaoAlocacao,
  EstadoAtivo,
  Prisma,
  SituacaoAlocacao,
  TipoEstadoAtivo,
  TipoTurno,
} from '@/generated/prisma/client';
import { obterTurnoVigente } from '@/modules/gerador-turno/anexos/turno.util';
import { obterJanelaTurnoAtual } from '@/modules/gerador-turno/anexos/janela.util';
import { PrismaService } from '@/prisma/prisma.service';
import { TYPES_NOTICES } from '@/utils/types-notices.cosnt';
import {
  EstadoTrocadoEvent,
  EstadoAtivoService,
} from '@/web-socket/estado-ativo/estado-ativo.service';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Cron } from '@nestjs/schedule';

/* ==================== TIPOS ==================== */

type OrigemRotacao = 'cron' | 'boot' | 'manual';

interface RotacaoInterna {
  fechados: number;
  criados: number;
  ignorados: number;
  semAlocacao: number;
  eventos: EstadoTrocadoEvent[];
}

export interface ResultadoRotacao {
  fechados: number;
  criados: number;
  ignorados: number;
  semAlocacao: number;
  eventos: number;
}

@Injectable()
export class EstadoAtivoScheduleService implements OnApplicationBootstrap {
  private readonly logger = new Logger(EstadoAtivoScheduleService.name);

  /** Evita sobreposição caso uma execução demore mais que o esperado. */
  private executando = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly estadoAtivoService: EstadoAtivoService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /* ==================== PONTOS DE ENTRADA ==================== */

  /**
   * Rotação nos horários oficiais.
   * Segundo 5 (e não 0): evita que jitter de milissegundos caia em 05:59:59.9
   * e obterTurnoVigente() resolva o turno anterior.
   */
  @Cron('5 6,14,22 * * *', {
    name: 'rotacao-estado-ativo',
    timeZone: 'America/Sao_Paulo',
    waitForCompletion: true,
  })
  async rotacionarNoHorario(): Promise<void> {
    await this.executarCiclo('cron');
  }

  /**
   * Catch-up no boot: só rotaciona se houver estado de turno anterior.
   * Sem esta guarda, um restart às 06:01 — depois do cron já ter rodado —
   * fecharia o estado novo com 1 minuto de duração.
   */
  async onApplicationBootstrap(): Promise<void> {
    try {
      const janela = obterJanelaTurnoAtual();

      const atrasados = await this.prisma.client.estadoAtivo.count({
        where: { status: true, dataInicial: { lt: janela.inicio } },
      });

      if (atrasados === 0) {
        this.logger.log(
          `[ROTACAO] boot: estados já pertencem ao turno ${janela.turno} ` +
            `(início ${janela.inicio.toISOString()}); nada a fazer.`,
        );
        return;
      }

      this.logger.warn(
        `[ROTACAO] boot: ${atrasados} estado(s) de turno anterior; rotacionando.`,
      );

      await this.executarCiclo('boot');
    } catch (error) {
      this.logger.error(
        `${TYPES_NOTICES.SERVICE_FAILURE} - onApplicationBootstrap()`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /** Rotação manual imediata — validação. Grava duração parcial. */
  async forcarRotacao(): Promise<ResultadoRotacao> {
    return this.executarCiclo('manual');
  }

  private async executarCiclo(
    origem: OrigemRotacao,
  ): Promise<ResultadoRotacao> {
    const vazio: ResultadoRotacao = {
      fechados: 0,
      criados: 0,
      ignorados: 0,
      semAlocacao: 0,
      eventos: 0,
    };

    if (this.executando) {
      this.logger.debug(
        `[ROTACAO] ${origem}: execução anterior em andamento; pulando.`,
      );
      return vazio;
    }

    this.executando = true;
    try {
      return await this.initializeActiveStates(origem);
    } catch (error) {
      this.logger.error(
        `${TYPES_NOTICES.SERVICE_FAILURE} - ${origem}`,
        error instanceof Error ? error.stack : String(error),
      );
      return vazio;
    } finally {
      this.executando = false;
    }
  }

  /* ==================== ROTAÇÃO ==================== */

  async initializeActiveStates(
    origem: OrigemRotacao = 'manual',
  ): Promise<ResultadoRotacao> {
    const agora = new Date();
    const turno = obterTurnoVigente(agora) as unknown as TipoTurno;

    const interno = await this.prisma.$transaction(
      (tx: Prisma.TransactionClient) => this.rotacionar(tx, turno, agora),
      { timeout: 30_000 },
    );

    const resultado: ResultadoRotacao = {
      fechados: interno.fechados,
      criados: interno.criados,
      ignorados: interno.ignorados,
      semAlocacao: interno.semAlocacao,
      eventos: interno.eventos.length,
    };

    if (interno.fechados === 0 && interno.criados === 0) {
      this.logger.debug(
        `[ROTACAO] ${origem}: nenhum estado aberto; nada a fazer.`,
      );
      return resultado;
    }

    this.logger.log(
      `[ROTACAO] ${origem} | ${turno} | ${agora.toISOString()} | ` +
        `fechados=${resultado.fechados} criados=${resultado.criados} ` +
        `ignorados=${resultado.ignorados} semAlocacao=${resultado.semAlocacao} ` +
        `eventos=${resultado.eventos}`,
    );

    /* ===== PÓS-COMMIT =====
     * 'estado.trocado' já é consumido por EstadoAtivoGateway.onEstadoTrocado,
     * que faz o fanout de estadoAtivoTrocado, setorResumo, estadoContador e
     * historicoAtualizado. Nenhum evento novo é necessário. */
    for (const evento of interno.eventos) {
      try {
        evento.setorId = await this.estadoAtivoService.obterSetorDoTag(
          evento.ativo,
        );

        // Sem isto, o tick continua contando desde o estado já fechado.
        this.estadoAtivoService.iniciarContador(evento.atual, evento.setorId);

        this.eventEmitter.emit('estado.trocado', evento);
      } catch (error) {
        this.logger.error(
          `[ROTACAO] falha ao publicar ativo ${evento.ativo}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }

    if (interno.eventos.length > 0) {
      this.logger.log(
        `[ROTACAO] ${interno.eventos.length} 'estado.trocado' emitido(s) — ` +
          `cronômetros reiniciados.`,
      );
    }

    return resultado;
  }

  private async rotacionar(
    tx: Prisma.TransactionClient,
    turno: TipoTurno,
    agora: Date,
  ): Promise<RotacaoInterna> {
    /* 1. Estados abertos */
    const abertos = await tx.estadoAtivo.findMany({
      where: { status: true },
      orderBy: { dataInicial: 'desc' },
    });

    if (abertos.length === 0) {
      return {
        fechados: 0,
        criados: 0,
        ignorados: 0,
        semAlocacao: 0,
        eventos: [],
      };
    }

    /* 2. Vigente por ativo. Duplicados são fechados; só um novo por ativo. */
    const vigentePorTag = new Map<string, (typeof abertos)[number]>();
    for (const e of abertos) {
      if (!vigentePorTag.has(e.tagAtivoId)) vigentePorTag.set(e.tagAtivoId, e);
    }

    /* 3. Fecha TODOS os abertos.
     *    `update` individual (não updateMany): o evento exige o registro
     *    completo em `anterior`. */
    const agoraMs = agora.getTime();
    const fechadosPorId = new Map<string, EstadoAtivo>();

    for (const e of abertos) {
      const duracao = Math.max(
        0,
        Math.floor((agoraMs - e.dataInicial.getTime()) / 1000),
      );

      const fechado = await tx.estadoAtivo.update({
        where: { id: e.id },
        data: { status: false, dataFinal: agora, duracao },
      });

      fechadosPorId.set(e.id, fechado as unknown as EstadoAtivo);
    }

    /* 4. Alocação vigente no turno atual, por ativo */
    const alocacoes = await tx.alocacaoOperacional.findMany({
      where: {
        turno,
        status: true,
        situacao: SituacaoAlocacao.ALOCADO,
        condicao: CondicaoAlocacao.ACEITO,
      },
      select: { id: true, tagAtivoId: true },
    });

    const alocacaoPorTag = new Map(alocacoes.map((a) => [a.tagAtivoId, a.id]));

    /* 5. Cria um novo estado sobre cada ativo, herdando tipoEstado e ocorrência */
    let semAlocacao = 0;
    const eventos: EstadoTrocadoEvent[] = [];

    for (const [tagAtivoId, e] of vigentePorTag) {
      const alocacaoNova = alocacaoPorTag.get(tagAtivoId);

      if (!alocacaoNova) {
        semAlocacao += 1;
        this.logger.warn(
          `[ROTACAO] Ativo ${tagAtivoId} sem alocação no turno ${turno}; ` +
            `herdando alocação anterior (${e.alocacaoId}).`,
        );
      }

      const novo = await tx.estadoAtivo.create({
        data: {
          alocacaoId: alocacaoNova ?? e.alocacaoId,
          tagAtivoId,
          tipoEstado: e.tipoEstado,
          dataInicial: agora,
          dataFinal: null,
          duracao: null,
          status: true,
          // A falha atravessa a rotação: mesmo ocorrenciaId no novo estado
          ocorrenciaId:
            e.tipoEstado === TipoEstadoAtivo.FALHA ? e.ocorrenciaId : null,
        },
      });

      eventos.push({
        ativo: tagAtivoId,
        anterior: fechadosPorId.get(e.id) ?? null,
        atual: novo as unknown as EstadoAtivo,
        setorId: null, // preenchido após o commit
      });
    }

    return {
      fechados: abertos.length,
      criados: eventos.length,
      ignorados: abertos.length - vigentePorTag.size,
      semAlocacao,
      eventos,
    };
  }
}
