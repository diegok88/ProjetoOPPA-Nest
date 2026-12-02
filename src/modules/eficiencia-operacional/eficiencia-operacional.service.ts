import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@/generated/prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import {
  EficienciaOperacional,
  EficienciaOperacionalListagem,
  EficienciaConsolidada,
  EficienciaGestorTotal,
  EficienciaOperadorResumo,
  PeriodoConsolidado,
  RegistroEficiencia,
} from './entities/eficiencia-operacional.entity';
import { CreateEficienciaOperacionalDto } from './dto/create-eficiencia-operacional.dto';
import { UpdateEficienciaOperacionalDto } from './dto/update-eficiencia-operacional.dto';
import { QueryEficienciaOperacionalFilterDto } from './dto/query-eficiencia-operacional.dto';
import {
  CONSULTAS,
  DESVIOS,
} from './entities/query-eficiencia-operacional.const';
import { TYPES_NOTICES } from '@/utils/types-notices.cosnt';

@Injectable()
export class EficienciaOperacionalService {
  private readonly logger = new Logger(EficienciaOperacionalService.name);

  constructor(private readonly prisma: PrismaService) {}

  /* ==========================================================
   * CRUD
   * ========================================================== */

  async create(
    dto: CreateEficienciaOperacionalDto,
  ): Promise<EficienciaOperacional> {
    try {
      const registro = await this.prisma.client.eficienciaOperacional.create({
        data: { ...dto } as Prisma.EficienciaOperacionalUncheckedCreateInput,
      });
      return this.serializar(registro);
    } catch (error) {
      this.logger.error(
        `${TYPES_NOTICES.SERVICE_FAILURE} - create()`,
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
  }

  async findAllPagination(query: QueryEficienciaOperacionalFilterDto): Promise<{
    dados: EficienciaOperacionalListagem[];
    total: number;
    pagina: number;
    tamanho: number;
  }> {
    try {
      const page = Math.max(1, Number(query.page) || 1);
      const size = Math.min(500, Math.max(1, Number(query.size) || 10));
      const where = this.montarWhere(query);
      const consulta = query.consulta
        ? CONSULTAS[query.consulta]
        : CONSULTAS.eficiencia_padrao;

      const [listar, total] = await this.prisma.client.$transaction([
        this.prisma.client.eficienciaOperacional.findMany({
          ...consulta,
          where,
          skip: (page - 1) * size,
          take: size,
        }),
        this.prisma.client.eficienciaOperacional.count({ where }),
      ]);

      const dados = listar.map((registro) => this.serializar(registro));

      this.logger.log(
        `[EFICIENCIA_LISTAR] operadores=${
          query.operadorIds?.length ?? (query.operadorId ? 1 : 0)
        } ` +
          `dia=${query.diaOperacionalInicio ?? '*'}_${query.diaOperacionalFim ?? '*'} ` +
          `page=${page} size=${size} retornados=${dados.length} total=${total}`,
      );

      if (dados.length < total) {
        this.logger.warn(
          `[EFICIENCIA_LISTAR] resultado truncado: ${dados.length} de ${total}. ` +
            `A soma no cliente NÃO representa o período completo.`,
        );
      }

      return {
        dados: dados as EficienciaOperacionalListagem[],
        total,
        pagina: page,
        tamanho: size,
      };
    } catch (error) {
      this.logger.error(
        `${TYPES_NOTICES.SERVICE_FAILURE} - findAllPagination()`,
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
  }

  private ehDecimal(valor: unknown): boolean {
    if (valor === null || typeof valor !== 'object') return false;

    // 1) API oficial do Prisma, quando disponível
    const ref = Prisma as unknown as {
      Decimal?: { isDecimal?: (v: unknown) => boolean };
    };
    if (typeof ref.Decimal?.isDecimal === 'function') {
      try {
        if (ref.Decimal.isDecimal(valor)) return true;
      } catch {
        /* segue para as outras checagens */
      }
    }

    const v = valor as {
      constructor?: { name?: string };
      toFixed?: unknown;
      s?: unknown;
      e?: unknown;
      d?: unknown;
    };

    // 2) nome da classe: Decimal, Decimal2, Decimal3...
    if ((v.constructor?.name ?? '').startsWith('Decimal')) return true;

    // 3) formato interno do decimal.js: { s, e, d }
    return (
      typeof v.toFixed === 'function' &&
      typeof v.s === 'number' &&
      typeof v.e === 'number' &&
      Array.isArray(v.d)
    );
  }

  private serializar<T>(valor: T): T {
    if (valor === null || valor === undefined) return valor;

    if (Array.isArray(valor)) {
      return valor.map((item) => this.serializar(item)) as unknown as T;
    }

    if (valor instanceof Date) return valor;

    if (this.ehDecimal(valor)) {
      const n = Number(String(valor));
      return (Number.isFinite(n) ? n : null) as unknown as T;
    }

    if (typeof valor === 'object') {
      const saida: Record<string, unknown> = {};
      for (const [chave, item] of Object.entries(
        valor as Record<string, unknown>,
      )) {
        saida[chave] = this.serializar(item);
      }
      return saida as T;
    }

    return valor;
  }

  async findOneFirst(
    query: QueryEficienciaOperacionalFilterDto,
  ): Promise<EficienciaOperacionalListagem> {
    try {
      const where = this.montarWhere(query);
      const consulta = query.consulta
        ? CONSULTAS[query.consulta]
        : CONSULTAS.eficiencia_operador;

      const registro = await this.prisma.client.eficienciaOperacional.findFirst(
        {
          ...consulta,
          where,
        },
      );

      if (!registro) {
        throw new NotFoundException('Registro de eficiência não encontrado.');
      }

      return this.serializar(registro) as EficienciaOperacionalListagem;
    } catch (error) {
      this.logger.error(
        `${TYPES_NOTICES.SERVICE_FAILURE} - findOneFirst()`,
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
  }

  async findOne(id: string): Promise<EficienciaOperacionalListagem> {
    try {
      const registro = await this.prisma.client.eficienciaOperacional.findFirst(
        {
          where: { id },
          include: { alocacao: true, operador: true },
        },
      );

      if (!registro) {
        throw new NotFoundException('Registro de eficiência não encontrado.');
      }

      return this.serializar(registro) as EficienciaOperacionalListagem;
    } catch (error) {
      this.logger.error(
        `${TYPES_NOTICES.SERVICE_FAILURE} - findOne()`,
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
  }

  async update(
    id: string,
    dto: UpdateEficienciaOperacionalDto,
  ): Promise<EficienciaOperacional> {
    try {
      await this.findOne(id);
      const registro = await this.prisma.client.eficienciaOperacional.update({
        where: { id },
        data: { ...dto } as Prisma.EficienciaOperacionalUncheckedUpdateInput,
      });
      return this.serializar(registro);
    } catch (error) {
      this.logger.error(
        `${TYPES_NOTICES.SERVICE_FAILURE} - update()`,
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
  }

  async deactive(id: string): Promise<EficienciaOperacional> {
    try {
      await this.findOne(id);
      const registro = await this.prisma.client.eficienciaOperacional.update({
        where: { id },
        data: { status: false },
      });
      return this.serializar(registro);
    } catch (error) {
      this.logger.error(
        `${TYPES_NOTICES.SERVICE_FAILURE} - deactive()`,
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
  }

  async remove(id: string): Promise<EficienciaOperacional> {
    try {
      await this.findOne(id);
      const registro = await this.prisma.client.eficienciaOperacional.delete({
        where: { id },
      });
      return this.serializar(registro);
    } catch (error) {
      this.logger.error(
        `${TYPES_NOTICES.SERVICE_FAILURE} - remove()`,
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
  }

  /* ==========================================================
   * CONSOLIDADO DE UM OPERADOR
   * ========================================================== */

  async consolidationEfficiency(
    operadorId: string,
    filtro?: { mes?: number; ano?: number },
    tx?: Prisma.TransactionClient,
  ): Promise<EficienciaConsolidada> {
    try {
      const client = tx ?? this.prisma.client;
      const periodo = this.periodoDe(filtro?.mes, filtro?.ano);

      const registros = await client.eficienciaOperacional.findMany({
        where: {
          operadorId,
          status: true,
          diaOperacional: { gte: periodo.inicio, lte: periodo.fim },
        },
        orderBy: { dataRegistro: 'desc' },
      });

      this.logger.log(
        `[EFICIENCIA_CONSOLIDADO] operadorId=${operadorId} ` +
          `periodo=${periodo.rotulo} registros=${registros.length}`,
      );

      if (registros.length === 0) {
        this.logger.warn(TYPES_NOTICES.EMPTY_LIST);
        return this.consolidatedEmpty(operadorId, periodo);
      }

      return this.consolidarRegistros(registros, operadorId, periodo);
    } catch (error) {
      this.logger.error(
        `${TYPES_NOTICES.SERVICE_FAILURE} - consolidationEfficiency()`,
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
  }

  /* ==========================================================
   * LISTA LEVE POR OPERADOR (gestor)
   * ========================================================== */

  async resumoOperadoresDoGestor(
    gestorId: string,
    filtro?: { mes?: number; ano?: number },
    tx?: Prisma.TransactionClient,
  ): Promise<EficienciaOperadorResumo[]> {
    try {
      const { periodo, operadores, porOperador } =
        await this.carregarDadosGestor(gestorId, filtro, tx);

      this.logger.log(
        `[EFICIENCIA_GESTOR_RESUMO] gestorId=${gestorId} ` +
          `periodo=${periodo.rotulo} operadores=${operadores.length}`,
      );

      if (operadores.length === 0) {
        this.logger.warn(
          `[EFICIENCIA_GESTOR_RESUMO] nenhum operador vinculado a ${gestorId}`,
        );
        return [];
      }

      return operadores
        .map((o): EficienciaOperadorResumo => {
          const doOperador = porOperador.get(o.id) ?? [];
          const c =
            doOperador.length === 0
              ? this.consolidatedEmpty(o.id, periodo)
              : this.consolidarRegistros(doOperador, o.id, periodo);

          return {
            operadorId: o.id,
            nome: o.nome,
            cracha: o.cracha,
            qtdRegistros: c.qtdRegistros,
            qtdDias: c.qtdDias,
            eficFalta: c.eficFalta,
            eficAtraso: c.eficAtraso,
            eficTotalSoma: c.eficTotalSoma,
            eficTotalMedia: c.eficTotalMedia,
          };
        })
        .sort((a, b) => b.eficTotalMedia - a.eficTotalMedia);
    } catch (error) {
      this.logger.error(
        `${TYPES_NOTICES.SERVICE_FAILURE} - resumoOperadoresDoGestor()`,
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
  }

  /* ==========================================================
   * TOTAL SOMADO DA EQUIPE (gestor)
   * ========================================================== */

  async consolidationTotalDoGestor(
    gestorId: string,
    filtro?: { mes?: number; ano?: number },
    tx?: Prisma.TransactionClient,
  ): Promise<EficienciaGestorTotal> {
    try {
      const { periodo, operadores, registros, porOperador } =
        await this.carregarDadosGestor(gestorId, filtro, tx);

      this.logger.log(
        `[EFICIENCIA_GESTOR_TOTAL] gestorId=${gestorId} ` +
          `periodo=${periodo.rotulo} operadores=${operadores.length} ` +
          `registros=${registros.length}`,
      );

      if (operadores.length === 0) {
        this.logger.warn(
          `[EFICIENCIA_GESTOR_TOTAL] nenhum operador vinculado a ${gestorId}`,
        );
        return {
          ...this.consolidatedEmpty(gestorId, periodo),
          gestorId,
          qtdOperadores: 0,
          qtdOperadoresComRegistro: 0,
        };
      }

      const comRegistro = new Set(
        registros.map((r) => r.operadorId).filter(Boolean),
      ).size;

      // atributo por pessoa: média entre operadores, não entre lançamentos
      const compTemp = operadores
        .map((o) => this.compTempDoOperador(porOperador.get(o.id) ?? []))
        .filter((v): v is { comp: number; temp: number } => v !== null);

      const base = compTemp.length;

      const eficCompOper =
        base === 0
          ? 0
          : Math.round(compTemp.reduce((acc, v) => acc + v.comp, 0) / base);

      const eficTempEmp =
        base === 0
          ? 0
          : Math.round(compTemp.reduce((acc, v) => acc + v.temp, 0) / base);

      this.logger.log(
        `[EFICIENCIA_GESTOR_TOTAL] compOper=${eficCompOper} ` +
          `tempEmp=${eficTempEmp} base=${base}`,
      );

      return {
        ...this.consolidarRegistros(registros, gestorId, periodo, false),
        gestorId,
        qtdOperadores: operadores.length,
        qtdOperadoresComRegistro: comRegistro,
        eficCompOper,
        eficTempEmp,
      };
    } catch (error) {
      this.logger.error(
        `${TYPES_NOTICES.SERVICE_FAILURE} - consolidationTotalDoGestor()`,
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
  }

  private compTempDoOperador(
    registros: RegistroEficiencia[],
  ): { comp: number; temp: number } | null {
    const valido = registros.find((r) => (r.eficCompOper ?? 0) > 0);
    if (!valido) return null;

    return {
      comp: Number(valido.eficCompOper) || 0,
      temp: Number(valido.eficTempEmp) || 0,
    };
  }
  /* ==========================================================
   * HELPERS DE PERÍODO
   * ========================================================== */

  private periodoDe(mes?: number, ano?: number): PeriodoConsolidado {
    if (!mes || !ano || mes < 1 || mes > 12) return this.currentMonthPeriod();

    const mm = String(mes).padStart(2, '0');
    const ultimoDia = new Date(Date.UTC(ano, mes, 0)).getUTCDate();

    return {
      inicio: `${ano}-${mm}-01`,
      fim: `${ano}-${mm}-${String(ultimoDia).padStart(2, '0')}`,
      rotulo: `${mm}/${ano}`,
    };
  }

  private currentMonthPeriod(): PeriodoConsolidado {
    const partes = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(new Date());

    const ano = Number(partes.find((p) => p.type === 'year')?.value);
    const mes = Number(partes.find((p) => p.type === 'month')?.value);

    return this.periodoDe(mes, ano);
  }

  private round(valor: number): number {
    return Number(valor.toFixed(2));
  }

  /* ==========================================================
   * MONTAGEM DO WHERE
   * ========================================================== */

  private montarWhere(
    query: QueryEficienciaOperacionalFilterDto,
  ): Prisma.EficienciaOperacionalWhereInput {
    const where: Prisma.EficienciaOperacionalWhereInput = {};

    if (query.codigo !== undefined) where.codigo = query.codigo;
    if (query.status !== undefined) where.status = query.status;
    if (query.statusDispFolg !== undefined) {
      where.statusDispFolg = query.statusDispFolg;
    }

    if (query.operadorId) {
      where.operadorId = query.operadorId;
    } else if (query.operadorIds?.length) {
      where.operadorId = { in: query.operadorIds };
    }

    if (query.diaOperacionalInicio && query.diaOperacionalFim) {
      where.diaOperacional = {
        gte: query.diaOperacionalInicio,
        lte: query.diaOperacionalFim,
      };
    } else if (query.diaOperacionalInicio) {
      where.diaOperacional = { gte: query.diaOperacionalInicio };
    } else if (query.diaOperacionalFim) {
      where.diaOperacional = { lte: query.diaOperacionalFim };
    }

    if (query.dataInicial && query.dataFinal) {
      where.dataRegistro = { gte: query.dataInicial, lte: query.dataFinal };
    } else if (query.dataInicial) {
      where.dataRegistro = { gte: query.dataInicial };
    } else if (query.dataFinal) {
      where.dataRegistro = { lte: query.dataFinal };
    }

    if (query.desvios) {
      Object.assign(where, DESVIOS[query.desvios]());
    }

    return where;
  }

  /* ==========================================================
   * AGREGADOR ÚNICO
   * ========================================================== */

  private consolidatedEmpty(
    operadorId: string,
    periodo: PeriodoConsolidado,
  ): EficienciaConsolidada {
    return {
      operadorId,
      periodo,
      qtdRegistros: 0,
      qtdDias: 0,
      qtdOcorrencia: 0,
      qtdFluxoOcorrencia: 0,
      eficConforme: 0,
      eficFalta: 0,
      eficAtraso: 0,
      eficAntecipado: 0,
      eficSuspensao: 0,
      eficAdvertencia: 0,
      eficOrientacao: 0,
      eficRecusado: 0,
      eficAceito: 0,
      eficOcorCausaOperRes: 0,
      eficOcorCausaMantRes: 0,
      eficOcorCausaQualRes: 0,
      eficOcorOper: 0,
      eficOcorSup: 0,
      eficOcorMan: 0,
      eficErroFalha: 0,
      eficAcertoFalha: 0,
      eficTempoFalha: 0,
      eficTempoAtividade: 0,
      eficProduzindo: 0,
      eficFalha: 0,
      eficParada: 0,
      eficProduzindoTotal: 0,
      eficFalhaTotal: 0,
      eficParadaTotal: 0,
      eficCompOper: 0,
      eficTempEmp: 0,
      eficTotalSoma: 0,
      eficTotalMedia: 0,
    };
  }

  private consolidarRegistros(
    registros: RegistroEficiencia[],
    id: string,
    periodo: PeriodoConsolidado,
    manterCompTemp = true,
  ): EficienciaConsolidada {
    if (registros.length === 0) return this.consolidatedEmpty(id, periodo);

    const soma = (ler: (r: RegistroEficiencia) => number): number =>
      registros.reduce((acc, r) => acc + ler(r), 0);

    const total = registros.length;

    const eficProduzindoTotal = soma((r) => r.eficProduzindo ?? 0);
    const eficFalhaTotal = soma((r) => r.eficFalha ?? 0);
    const eficParadaTotal = soma((r) => r.eficParada ?? 0);
    const eficConforme = soma((r) => r.eficConforme ?? 0);
    const eficFalta = soma((r) => r.eficFalta ?? 0);
    const eficAtraso = soma((r) => r.eficAtraso ?? 0);
    const eficAntecipado = soma((r) => r.eficAntecipado ?? 0);
    const eficSuspensao = soma((r) => r.eficSuspensao ?? 0);
    const eficAdvertencia = soma((r) => r.eficAdvertencia ?? 0);
    const eficOrientacao = soma((r) => r.eficOrientacao ?? 0);
    const eficRecusado = soma((r) => r.eficRecusado ?? 0);
    const eficAceito = soma((r) => r.eficAceito ?? 0);
    const eficErroFalha = soma((r) => r.eficErroFalha ?? 0);
    const qtdOcorrencia = soma((r) => r.qtdOcorrencia ?? 0);
    const qtdFluxoOcorrencia = soma((r) => r.qtdFluxoOcorrencia ?? 0);
    const eficOcorCausaOperRes = soma((r) => r.eficOcorCausaOperRes ?? 0);
    const eficOcorCausaMantRes = soma((r) => r.eficOcorCausaMantRes ?? 0);
    const eficOcorCausaQualRes = soma((r) => r.eficOcorCausaQualRes ?? 0);
    const eficOcorOper = soma((r) => r.eficOcorOper ?? 0);
    const eficOcorSup = soma((r) => r.eficOcorSup ?? 0);
    const eficOcorMan = soma((r) => r.eficOcorMan ?? 0);
    const eficTempoFalhaSoma = soma((r) => r.eficTempoFalha ?? 0);
    const eficTempoAtividadeSoma = soma((r) => r.eficTempoAtividade ?? 0);
    const eficTotalSoma = registros.reduce(
      (acc, r) => acc + Number(r.eficTotal ?? 0),
      0,
    );

    const eficAcertoFalha = qtdOcorrencia - eficErroFalha;

    const ultimoValido =
      registros.find((r) => (r.eficCompOper ?? 0) > 0) ?? registros[0];

    const dias = new Set(
      registros.map((r) => r.diaOperacional).filter(Boolean),
    );

    return {
      operadorId: id,
      periodo,
      qtdRegistros: total,
      qtdDias: dias.size,
      qtdOcorrencia,
      qtdFluxoOcorrencia,
      eficConforme,
      eficFalta,
      eficAtraso,
      eficAntecipado,
      eficSuspensao,
      eficAdvertencia,
      eficOrientacao,
      eficRecusado,
      eficAceito,
      eficOcorCausaOperRes,  
      eficOcorCausaMantRes,
      eficOcorCausaQualRes,
      eficOcorOper,
      eficOcorSup,
      eficOcorMan,
      eficErroFalha,
      eficAcertoFalha,
      eficTempoFalha: this.round(eficTempoFalhaSoma / qtdOcorrencia),
      eficTempoAtividade: this.round(
        eficTempoAtividadeSoma / qtdFluxoOcorrencia,
      ),
      eficProduzindo: this.round(eficProduzindoTotal / total),
      eficFalha: this.round(eficFalhaTotal / total),
      eficParada: this.round(eficParadaTotal / total),
      eficProduzindoTotal,
      eficFalhaTotal,
      eficParadaTotal,
      eficCompOper: manterCompTemp ? ultimoValido.eficCompOper ?? 0 : 0,
      eficTempEmp: manterCompTemp ? ultimoValido.eficTempEmp ?? 0 : 0,
      eficTotalSoma: this.round(eficTotalSoma),
      eficTotalMedia: this.round(eficTotalSoma / total),
    };
  }

  /* ==========================================================
   * BASE COMUM DO GESTOR
   * ========================================================== */

  private async carregarDadosGestor(
    gestorId: string,
    filtro?: { mes?: number; ano?: number },
    tx?: Prisma.TransactionClient,
  ): Promise<{
    periodo: PeriodoConsolidado;
    operadores: { id: string; nome: string | null; cracha: number | null }[];
    registros: RegistroEficiencia[];
    porOperador: Map<string, RegistroEficiencia[]>;
  }> {
    const client = tx ?? this.prisma.client;
    const periodo = this.periodoDe(filtro?.mes, filtro?.ano);
    const operadores = await this.operadoresDoGestor(gestorId, client);

    if (operadores.length === 0) {
      return {
        periodo,
        operadores: [],
        registros: [],
        porOperador: new Map(),
      };
    }

    const registros = await client.eficienciaOperacional.findMany({
      where: {
        operadorId: { in: operadores.map((o) => o.id) },
        status: true,
        diaOperacional: { gte: periodo.inicio, lte: periodo.fim },
      },
      orderBy: { dataRegistro: 'desc' },
    });

    const porOperador = new Map<string, RegistroEficiencia[]>();

    for (const r of registros) {
      if (!r.operadorId) continue;
      const bucket = porOperador.get(r.operadorId);
      if (bucket) bucket.push(r);
      else porOperador.set(r.operadorId, [r]);
    }

    return { periodo, operadores, registros, porOperador };
  }

  private async operadoresDoGestor(
    gestorId: string,
    client: Prisma.TransactionClient | PrismaService['client'],
  ): Promise<{ id: string; nome: string | null; cracha: number | null }[]> {
    const vinculos = await client.gestor.findMany({
      where: { gestorId },
      select: {
        colaborador: {
          select: {
            id: true,
            nome: true,
            cracha: true,
            dataDesligamento: true,
          },
        },
      },
    });

    const unicos = new Map<
      string,
      { id: string; nome: string | null; cracha: number | null }
    >();

    for (const v of vinculos) {
      const c = v.colaborador;
      if (!c) continue;
      if (c.dataDesligamento) continue;
      if (!unicos.has(c.id)) {
        unicos.set(c.id, { id: c.id, nome: c.nome, cracha: c.cracha });
      }
    }

    return [...unicos.values()].sort(
      (a, b) => (a.cracha ?? 0) - (b.cracha ?? 0),
    );
  }
}
