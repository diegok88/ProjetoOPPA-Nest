import {
  CondicaoAlocacao,
  CondicaoFluxo,
  Prisma,
  SituacaoPenalidade,
  TipoEstadoAtivo,
  TipoEstadoJornada,
  TipoJornada,
  TipoPenalidade,
  TipoTurno,
} from '@/generated/prisma/client';
import {
  AlocacaoAtivaComRelacoes,
  alocacaoAtivaInclude,
} from '@/modules/alocacao/entities/alocacao.entity';
import { obterJanelaTurnoAnterior } from '@/modules/gerador-turno/anexos/janela.util';
import { PrismaService } from '@/prisma/prisma.service';
import { TYPES_NOTICES } from '@/utils/types-notices.cosnt';
import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';

@Injectable()
export class EficienciaOperacionalScheduleService {
  private logger = new Logger(EficienciaOperacionalScheduleService.name);

  constructor(private readonly prisma: PrismaService) {}

  @Interval(60_000)
  async operationalEfficiencyRecorder(): Promise<void> {
    const janela = obterJanelaTurnoAnterior();
    try {
      await this.prisma.$transaction(
        async (tx: Prisma.TransactionClient) => {
          const estados = await this.findStatesActive(tx, janela);
          const jornada = await this.findWorkingHoursCounter(tx, janela);
          const penalidades = await this.findPenaltyCounter(tx, janela);
          const alocacoes = await this.findAllocationCounter(tx, janela);
          const duracaoFalha = await this.findOcorrenciaDuracaoMedia(
            tx,
            janela,
          );
          const statusFalha = await this.findOcorrenciaStatusFalha(tx, janela);
          const solucoes = await this.findOcorrenciaSolucao(tx, janela);
          const competencias = await this.findCompetenciaOperacionalCounter(
            tx,
            janela,
          );
          const causas = await this.findOcorrenciaCausa(tx, janela);
          const fluxos = await this.findFluxoAtividadeMedia(tx, janela);
          const tempoEmpresa = await this.findTempoEmpresa(tx, janela);
          //this.logger.debug(alocacaoCondicao);
        },
        { timeout: 30_000 },
      );
    } catch (error) {
      this.logger.log(
        TYPES_NOTICES.SERVICE_FAILURE,
        ' - operationalEfficiencyRecorder()',
      );
      throw error;
    }
  }

  private async findStatesActive(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
    agora: Date = new Date(),
  ): Promise<EstadosAtivosContador[]> {
    try {
      const alocacoes = await tx.alocacaoOperacional.findMany({
        where: { status: true, turno: janela.turno },
        select: { id: true },
      });

      const mapa = new Map<string, EstadosAtivosContador>(
        alocacoes.map((a) => [
          a.id,
          {
            alocacaoId: a.id,
            contador: { produzindo: 0, parada: 0, falha: 0 },
          },
        ]),
      );

      const obter = (alocacaoId: string): EstadosAtivosContador => {
        const existente = mapa.get(alocacaoId);
        if (existente) return existente;

        const novo: EstadosAtivosContador = {
          alocacaoId,
          contador: { produzindo: 0, parada: 0, falha: 0 },
        };
        mapa.set(alocacaoId, novo);
        return novo;
      };

      const somar = (
        linha: EstadosAtivosContador,
        tipoEstado: unknown,
        segundos: number,
      ): void => {
        const tipo = String(tipoEstado).toUpperCase();
        if (tipo === String(TipoEstadoAtivo.PRODUZINDO).toUpperCase())
          linha.contador.produzindo += segundos;
        else if (tipo === String(TipoEstadoAtivo.PARADA).toUpperCase())
          linha.contador.parada += segundos;
        else if (tipo === String(TipoEstadoAtivo.FALHA).toUpperCase())
          linha.contador.falha += segundos;
      };

      const daJanela = { alocacaoOperacional: { turno: janela.turno } };

      const grupos = await tx.estadoAtivo.groupBy({
        by: ['alocacaoId', 'tipoEstado'],
        where: {
          ...daJanela,
          status: false,
          duracao: { not: null },
          dataFinal: { gte: janela.inicio, lt: janela.fim },
        },
        _sum: { duracao: true },
      });

      for (const g of grupos) {
        somar(obter(g.alocacaoId), g.tipoEstado, g._sum.duracao ?? 0);
      }

      const abertos = await tx.estadoAtivo.findMany({
        where: {
          ...daJanela,
          status: true,
          dataInicial: { gte: janela.inicio, lt: janela.fim },
        },
        select: { alocacaoId: true, tipoEstado: true, dataInicial: true },
      });

      const teto = Math.min(agora.getTime(), janela.fim.getTime());

      for (const e of abertos) {
        const segundos = Math.max(
          0,
          Math.floor((teto - e.dataInicial.getTime()) / 1000),
        );
        somar(obter(e.alocacaoId), e.tipoEstado, segundos);
      }

      return [...mapa.values()];
    } catch (error) {
      this.logger.log(TYPES_NOTICES.SERVICE_FAILURE, ' - findStatesActive()');
      throw error;
    }
  }

  private async findWorkingHoursCounter(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
  ): Promise<ControleJornadaContador[]> {
    try {
      const alocacoes = await tx.alocacaoOperacional.findMany({
        where: { turno: janela.turno, status: true },
        select: { operadorId: true },
        orderBy: { codigo: 'asc' },
      });

      const operadorIds: string[] = [];

      for (const a of alocacoes) {
        const operadorId = a.operadorId;
        if (!operadorId) continue;
        if (!operadorIds.includes(operadorId)) operadorIds.push(operadorId);
      }

      if (operadorIds.length === 0) return [];

      const mapa = new Map<string, ControleJornadaContador>(
        operadorIds.map((id) => [
          id,
          {
            operadorId: id,
            contador: { atraso: 0, antecipado: 0, conforme: 0, faltas: 0 },
          },
        ]),
      );

      const registros = await tx.controleJornada.findMany({
        where: {
          usuarioId: { in: operadorIds },
          status: true,
          dataRegistro: { gte: janela.inicio, lt: janela.fim },
          OR: [
            { tipoJornada: null },
            { tipoJornada: { not: TipoJornada.SAIDA_INTERVALO } },
          ],
        },
        select: { usuarioId: true, estadoJornada: true },
      });

      let orfaos = 0;

      for (const r of registros) {
        const linha = mapa.get(r.usuarioId);
        if (!linha) {
          orfaos += 1;
          continue;
        }

        switch (r.estadoJornada) {
          case TipoEstadoJornada.ATRASO:
            linha.contador.atraso += 1;
            break;
          case TipoEstadoJornada.ANTECIPADO:
            linha.contador.antecipado += 1;
            break;
          case TipoEstadoJornada.FALTA:
            linha.contador.faltas += 1;
            break;
          case TipoEstadoJornada.CONFORME:
            linha.contador.conforme += 1;
            break;
          default:
            orfaos += 1;
            continue;
        }
      }

      if (orfaos > 0) {
        this.logger.warn(
          `[JORNADA] ${orfaos} registro(s) sem operador no turno ` +
            `${janela.turno} (${janela.diaOperacional})`,
        );
      }

      return [...mapa.values()].filter((l) => {
        const c = l.contador;
        return c.atraso + c.antecipado + c.conforme + c.faltas > 0;
      });
    } catch (error) {
      this.logger.log(TYPES_NOTICES.SERVICE_FAILURE, ' - findJornadaCounter()');
      throw error;
    }
  }

  private async findPenaltyCounter(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
  ): Promise<PenalidadeContador[]> {
    try {
      const usuarios = await tx.usuario.findMany({
        where: { turno: janela.turno, status: true },
        select: { id: true },
        orderBy: { cracha: 'asc' },
      });

      if (usuarios.length === 0) return [];

      const mapa = new Map<string, PenalidadeContador>(
        usuarios.map((u) => [
          u.id,
          {
            operadorId: u.id,
            contador: { orientacao: 0, advertencia: 0, suspensao: 0 },
          },
        ]),
      );

      const grupos = await tx.penalidade.groupBy({
        by: ['colaboradorId', 'tipoPenalidade'],
        where: {
          colaboradorId: { in: usuarios.map((u) => u.id) },
          status: true,
          situacaoPenalidade: { not: SituacaoPenalidade.CANCELADA },
          dataInicial: { lt: janela.fim },
          dataFinal: { gte: janela.inicio },
        },
        _count: { _all: true },
      });

      for (const g of grupos) {
        const linha = mapa.get(g.colaboradorId);
        if (!linha) continue;

        const total = g._count._all;

        switch (g.tipoPenalidade) {
          case TipoPenalidade.ORIENTACAO:
            linha.contador.orientacao += total;
            break;
          case TipoPenalidade.ADVERTENCIA:
            linha.contador.advertencia += total;
            break;
          case TipoPenalidade.SUSPENSAO:
            linha.contador.suspensao += total;
            break;
        }
      }

      return [...mapa.values()].filter(
        (l) =>
          l.contador.orientacao +
            l.contador.advertencia +
            l.contador.suspensao >
          0,
      );
    } catch (error) {
      this.logger.log(
        TYPES_NOTICES.SERVICE_FAILURE,
        ' - findPenalidadeCounter()',
      );
      throw error;
    }
  }

  private async findAllocationCounter(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
  ): Promise<AlocacaoContador[]> {
    try {
      const inicioValidade = new Date(
        janela.inicio.getTime() - DIAS_VALIDADE_ALOCACAO * MS_POR_DIA,
      );

      const alocacoes = await tx.alocacaoOperacional.findMany({
        where: {
          turno: janela.turno,
          status: true,
          operadorId: { not: null },
          alocadoEm: { gte: inicioValidade, lt: janela.fim },
        },
        select: {
          operadorId: true,
          condicao: true,
          alocadoEm: true,
        },
        orderBy: [{ alocadoEm: 'desc' }],
      });

      if (alocacoes.length === 0) {
        this.logger.warn(
          `[ALOCACAO] nenhum registro entre ${inicioValidade.toISOString()} ` +
            `e ${janela.fim.toISOString()} no turno ${janela.turno}`,
        );
        return [];
      }

      const inicioTurnoMs = janela.inicio.getTime();
      const fimTurnoMs = janela.fim.getTime();
      const aceitoEnum = String(CondicaoAlocacao.ACEITO).toUpperCase();

      const mapa = new Map<string, { aceito: number; recusado: number }>();

      for (const a of alocacoes) {
        const operadorId = a.operadorId;
        if (!operadorId) continue;

        const dataMs = a.alocadoEm?.getTime() ?? 0;
        const noTurno = dataMs >= inicioTurnoMs && dataMs < fimTurnoMs;
        const condicao = String(a.condicao ?? '').toUpperCase();

        const atual = mapa.get(operadorId) ?? { aceito: 0, recusado: 0 };

        if (condicao === aceitoEnum) {
          atual.aceito += 1;
        } else if (condicao.includes('RECUS')) {
          if (noTurno) atual.recusado += 1;
        }

        mapa.set(operadorId, atual);
      }

      return [...mapa.entries()]
        .filter(([, v]) => v.aceito + v.recusado > 0)
        .map(([operadorId, v]) => ({
          operadorId,
          contador: { aceito: v.aceito, recusado: v.recusado },
        }));
    } catch (error) {
      this.logger.log(
        TYPES_NOTICES.SERVICE_FAILURE,
        ' - findAlocacaoCounter()',
      );
      throw error;
    }
  }

  private async findOcorrenciaDuracaoMedia(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
  ): Promise<OcorrenciaDuracaoMediaContador> {
    try {
      const agregado = await tx.ocorrencia.aggregate({
        where: {
          status: true,
          dataInicial: { gte: janela.inicio, lt: janela.fim },
        },
        _count: { _all: true, duracaoFalhaRegistrado: true },
        _sum: { duracaoFalhaRegistrado: true },
      });

      const comDuracao = agregado._count.duracaoFalhaRegistrado;
      const soma = agregado._sum.duracaoFalhaRegistrado ?? 0;

      return {
        total: agregado._count._all,
        comDuracao,
        somaSegundos: soma,
        mediaSegundos: comDuracao > 0 ? Math.round(soma / comDuracao) : 0,
      };
    } catch (error) {
      this.logger.log(
        TYPES_NOTICES.SERVICE_FAILURE,
        ' - findOcorrenciaDuracaoMedia()',
      );
      throw error;
    }
  }

  private async findOcorrenciaStatusFalha(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
  ): Promise<OcorrenciaStatusFalhaContador> {
    try {
      const grupos = await tx.ocorrencia.groupBy({
        by: ['statusFalha'],
        where: {
          status: true,
          dataInicial: { gte: janela.inicio, lt: janela.fim },
        },
        _count: { _all: true },
      });

      const resultado: OcorrenciaStatusFalhaContador = {
        total: 0,
        statusFalha: 0,
        semStatusFalha: 0,
      };

      for (const g of grupos) {
        const total = g._count._all;
        resultado.total += total;
        if (g.statusFalha) resultado.statusFalha += total;
        else resultado.semStatusFalha += total;
      }

      return resultado;
    } catch (error) {
      this.logger.log(
        TYPES_NOTICES.SERVICE_FAILURE,
        ' - findOcorrenciaStatusFalha()',
      );
      throw error;
    }
  }

  private classificarPerfil(
    descricao: string | null | undefined,
  ): 'operador' | 'supervisao' | 'manutencao' | 'outros' {
    const d = String(descricao ?? '').toUpperCase();
    if (d.includes('MANUT')) return 'manutencao';
    if (d.includes('SUPERV') || d.includes('SUP')) return 'supervisao';
    if (d.includes('OPER')) return 'operador';
    return 'outros';
  }

  private async findOcorrenciaSolucao(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
  ): Promise<OcorrenciaSolucaoContador> {
    try {
      const ocorrencias = await tx.ocorrencia.findMany({
        where: {
          status: true,
          dataInicial: { gte: janela.inicio, lt: janela.fim },
        },
        select: {
          solucionadoId: true,
          solucionado: { select: { perfil: { select: { descricao: true } } } },
        },
      });

      const resultado: OcorrenciaSolucaoContador = {
        total: ocorrencias.length,
        operador: 0,
        supervisao: 0,
        manutencao: 0,
        semSolucao: 0,
        outros: 0,
      };

      for (const o of ocorrencias) {
        if (!o.solucionadoId) {
          resultado.semSolucao += 1;
          continue;
        }
        const perfil = this.classificarPerfil(o.solucionado?.perfil?.descricao);
        resultado[perfil] += 1;
      }

      if (resultado.outros > 0) {
        this.logger.warn(
          `[OCORRENCIA] ${resultado.outros} ocorrência(s) solucionada(s) por perfil não mapeado ` +
            `em ${janela.turno} (${janela.diaOperacional})`,
        );
      }

      return resultado;
    } catch (error) {
      this.logger.log(
        TYPES_NOTICES.SERVICE_FAILURE,
        ' - findOcorrenciaSolucao()',
      );
      throw error;
    }
  }

  private async findCompetenciaOperacionalCounter(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
  ): Promise<CompetenciaOperacionalContador[]> {
    try {
      const operadorIds = await this.operadoresDoTurno(tx, janela);
      if (operadorIds.length === 0) return [];

      const grupos = await tx.competenciaOperacional.groupBy({
        by: ['operadorId'],
        where: { operadorId: { in: operadorIds }, status: true },
        _count: { _all: true },
      });

      return grupos.map((g) => ({
        operadorId: g.operadorId,
        contador: { total: g._count._all },
      }));
    } catch (error) {
      this.logger.log(
        TYPES_NOTICES.SERVICE_FAILURE,
        ' - findCompetenciaOperacionalCounter()',
      );
      throw error;
    }
  }

  private classificarCausa(
    tipo: unknown,
  ): 'operacional' | 'manutencao' | 'qualidade' | 'naoClassificado' {
    const t = String(tipo ?? '').toUpperCase();
    if (t.includes('MANUT')) return 'manutencao';
    if (t.includes('QUALID')) return 'qualidade';
    if (t.includes('OPER')) return 'operacional';
    return 'naoClassificado';
  }

  private async findOcorrenciaCausa(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
  ): Promise<OcorrenciaCausaContador> {
    try {
      const grupos = await tx.ocorrencia.groupBy({
        by: ['tipoOcorrencia'],
        where: {
          status: true,
          dataInicial: { gte: janela.inicio, lt: janela.fim },
        },
        _count: { _all: true },
      });

      const resultado: OcorrenciaCausaContador = {
        total: 0,
        operacional: 0,
        manutencao: 0,
        qualidade: 0,
        naoClassificado: 0,
      };

      for (const g of grupos) {
        const total = g._count._all;
        resultado.total += total;
        resultado[this.classificarCausa(g.tipoOcorrencia)] += total;
      }

      return resultado;
    } catch (error) {
      this.logger.log(
        TYPES_NOTICES.SERVICE_FAILURE,
        ' - findOcorrenciaCausa()',
      );
      throw error;
    }
  }

  private async findFluxoAtividadeMedia(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
  ): Promise<FluxoAtividadeContador[]> {
    try {
      const operadorIds = await this.operadoresDoTurno(tx, janela);
      if (operadorIds.length === 0) return [];

      const fluxos = await tx.fluxoOcorrencia.findMany({
        where: {
          usuarioId: { in: operadorIds },
          status: true,
          condicaoFluxo: CondicaoFluxo.FINALIZADO,
          duracao: { not: null },
          dataInicial: { gte: janela.inicio, lt: janela.fim },
        },
        select: { usuarioId: true, duracao: true },
      });

      const mapa = new Map<string, FluxoAtividadeContador>();

      for (const f of fluxos) {
        const operadorId = f.usuarioId;
        if (!operadorId) continue;

        const segundos = f.duracao ?? 0;
        const linha = mapa.get(operadorId) ?? {
          operadorId,
          contador: { total: 0, somaSegundos: 0, mediaSegundos: 0 },
        };

        linha.contador.total += 1;
        linha.contador.somaSegundos += segundos;
        linha.contador.mediaSegundos = Math.round(
          linha.contador.somaSegundos / linha.contador.total,
        );

        mapa.set(operadorId, linha);
      }

      return [...mapa.values()];
    } catch (error) {
      this.logger.log(
        TYPES_NOTICES.SERVICE_FAILURE,
        ' - findFluxoAtividadeMedia()',
      );
      throw error;
    }
  }

  private async findTempoEmpresa(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
  ): Promise<TempoEmpresaContador[]> {
    try {
      const usuarios = await tx.usuario.findMany({
        where: { turno: janela.turno, status: true },
        select: { id: true, dataAdmissao: true, dataDesligamento: true },
        orderBy: { cracha: 'asc' },
      });

      const resultado: TempoEmpresaContador[] = [];
      let semAdmissao = 0;

      for (const u of usuarios) {
        const admissao: Date | null = u.dataAdmissao;

        if (admissao === null) {
          semAdmissao += 1;
          continue;
        }

        const referencia = u.dataDesligamento ?? new Date();
        const { anos, meses } = this.diferencaAnos(admissao, referencia);

        resultado.push({ operadorId: u.id, anos, meses });
      }

      if (semAdmissao > 0) {
        this.logger.warn(
          `[TEMPO_EMPRESA] ${semAdmissao} usuário(s) sem dataAdmissao no turno ` +
            `${janela.turno} (${janela.diaOperacional})`,
        );
      }

      return resultado;
    } catch (error) {
      this.logger.log(TYPES_NOTICES.SERVICE_FAILURE, ' - findTempoEmpresa()');
      throw error;
    }
  }

  private diferencaAnos(
    inicio: Date,
    fim: Date,
  ): { anos: number; meses: number } {
    let anos = fim.getFullYear() - inicio.getFullYear();
    let meses = fim.getMonth() - inicio.getMonth();

    if (fim.getDate() < inicio.getDate()) {
      meses -= 1;
    }

    if (meses < 0) {
      anos -= 1;
      meses += 12;
    }

    return { anos: Math.max(0, anos), meses: Math.max(0, meses) };
  }

  private async operadoresDoTurno(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
  ): Promise<string[]> {
    const usuarios = await tx.usuario.findMany({
      where: { turno: janela.turno, status: true },
      select: { id: true },
      orderBy: { cracha: 'asc' },
    });
    return usuarios.map((u) => u.id);
  }
}

interface JanelaTurno {
  turno: TipoTurno;
  inicio: Date;
  fim: Date;
  diaOperacional: string;
}

interface EstadosAtivosContador {
  alocacaoId: string;
  contador: { produzindo: number; parada: number; falha: number };
}

interface ControleJornadaContador {
  operadorId: string;
  contador: {
    atraso: number;
    antecipado: number;
    conforme: number;
    faltas: number;
  };
}

interface PenalidadeContador {
  operadorId: string;
  contador: {
    orientacao: number;
    advertencia: number;
    suspensao: number;
  };
}

export interface AlocacaoContador {
  operadorId: string;
  contador: {
    aceito: number;
    recusado: number;
  };
}

const DIAS_VALIDADE_ALOCACAO = 6;
const MS_POR_DIA = 24 * 60 * 60 * 1000;

export interface OcorrenciaDuracaoMediaContador {
  total: number;
  comDuracao: number;
  somaSegundos: number;
  mediaSegundos: number;
}

interface OcorrenciaStatusFalhaContador {
  total: number;
  statusFalha: number;
  semStatusFalha: number;
}

interface OcorrenciaSolucaoContador {
  total: number;
  operador: number;
  supervisao: number;
  manutencao: number;
  semSolucao: number;
  outros: number;
}

interface CompetenciaOperacionalContador {
  operadorId: string;
  contador: { total: number };
}

interface OcorrenciaCausaContador {
  total: number;
  operacional: number;
  manutencao: number;
  qualidade: number;
  naoClassificado: number;
}

interface FluxoAtividadeContador {
  operadorId: string;
  contador: {
    total: number;
    somaSegundos: number;
    mediaSegundos: number;
  };
}

interface TempoEmpresaContador {
  operadorId: string;
  anos: number;
  meses: number;
}
