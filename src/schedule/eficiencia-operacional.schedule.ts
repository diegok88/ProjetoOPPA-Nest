import {
  CondicaoAlocacao,
  CondicaoFluxo,
  Prisma,
  SituacaoDispensa,
  SituacaoPenalidade,
  TipoEstadoAtivo,
  TipoEstadoJornada,
  TipoJornada,
  TipoPenalidade,
  TipoTurno,
} from '@/generated/prisma/client';
import { GeradorEscalaService } from '@/modules/gerador-escala/gerador-escala.service';
import { obterJanelaTurnoAnterior } from '@/modules/gerador-turno/anexos/janela.util';
import { PrismaService } from '@/prisma/prisma.service';
import { TYPES_NOTICES } from '@/utils/types-notices.cosnt';
import { Injectable, Logger } from '@nestjs/common';
import { Cron, Interval } from '@nestjs/schedule';

const PESOS = {
  falta: -1.0,
  suspensao: -0.3,
  advertencia: -0.1,
  orientacao: -0.05,
  recusa: -0.05,
  aceite: 0.05,
  competencia: 0.02,
  causaOperacional: -0.05,
  resolucaoOperador: 0.02,
  tempoEmpresa: 0.02,
  tempoFalhaBom: 0.1,
  tempoFalhaRuim: -0.1,
  tempoAtividadeBom: 0.1,
  tempoAtividadeRuim: -0.1,
} as const;

const LIMITE_TEMPO_FALHA = 60;
const LIMITE_TEMPO_ATIVIDADE = 300;
const DIAS_VALIDADE_ALOCACAO = 6;
const MS_POR_DIA = 24 * 60 * 60 * 1000;

interface JanelaTurno {
  turno: TipoTurno;
  inicio: Date;
  fim: Date;
  diaOperacional: string;
}

interface EstadosAtivosContador {
  alocacaoId: string;
  operadorId: string | null;
  contador: { produzindo: number; parada: number; falha: number };
}

interface ControleJornadaContador {
  operadorId: string;
  alocacaoId: string | null;
  contador: {
    atraso: number;
    antecipado: number;
    conforme: number;
    faltas: number;
  };
}

interface PenalidadeContador {
  operadorId: string;
  alocacaoId: string | null;
  contador: { orientacao: number; advertencia: number; suspensao: number };
}

interface AlocacaoContador {
  operadorId: string;
  alocacaoId: string | null;
  contador: { aceito: number; recusado: number };
}

interface OcorrenciaResumoOperador {
  operadorId: string;
  alocacaoId: string | null;
  qtdOcorrencia: number;
  qtdComDuracaoFalha: number;
  somaDuracaoFalha: number;
  causaOperacional: number;
  causaManutencao: number;
  causaQualidade: number;
  resolvidoOperador: number;
  resolvidoSupervisao: number;
  resolvidoManutencao: number;
}

interface FluxoAtividadeContador {
  operadorId: string;
  alocacaoId: string | null;
  qtdFluxo: number;
  somaSegundos: number;
}

interface CompetenciaOperacionalContador {
  operadorId: string;
  alocacaoId: string | null;
  contador: { total: number };
}

interface TempoEmpresaContador {
  operadorId: string;
  alocacaoId: string | null;
  anos: number;
}

interface ColetaEficiencia {
  estados: EstadosAtivosContador[];
  jornada: ControleJornadaContador[];
  penalidades: PenalidadeContador[];
  alocacoes: AlocacaoContador[];
  ocorrencias: OcorrenciaResumoOperador[];
  fluxos: FluxoAtividadeContador[];
  competencias: CompetenciaOperacionalContador[];
  tempoEmpresa: TempoEmpresaContador[];
}

interface LinhaEficiencia {
  operadorId: string;
  alocacaoId: string | null;

  qtdOcorrencia: number;
  qtdFluxoOcorrencia: number;

  eficEstadoProduzindo: number;
  eficEstadoParada: number;
  eficEstadoFalha: number;

  eficAceito: number;
  eficRecusado: number;

  eficAtraso: number;
  eficAntecipado: number;
  eficConforme: number;
  eficFalta: number;

  eficOrientacao: number;
  eficAdvertencia: number;
  eficSuspensao: number;

  eficCompOper: number;
  eficTempEmp: number | null;

  eficErroFalha: number;
  eficTempoFalha: number;
  eficTempoAtividade: number;

  eficOcorCausaOperRes: number;
  eficOcorCausaMantRes: number;
  eficOcorCausaQualRes: number;

  eficOcorOper: number;
  eficOcorSup: number;
  eficOcorMan: number;

  // acumuladores internos — não vão para o banco
  _somaDuracaoFalha: number;
  _qtdComDuracaoFalha: number;
  _somaSegundosAtividade: number;
}

interface ContextoColaborador {
  operadorId: string;
  escala: string | null;
  escalaDeFolga: string;
  emFolga: boolean;
  temDispensa: boolean;
  statusDispFolg: boolean;
}

@Injectable()
export class EficienciaOperacionalScheduleService {
  private logger = new Logger(EficienciaOperacionalScheduleService.name);
  private executando = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly geradorEscala: GeradorEscalaService,
  ) {}

  //@Interval(60_000)
  @Cron('0 0,8,16 * * *', {
    name: 'eficiencia-operacional',
    timeZone: 'America/Sao_Paulo',
  })
  async operationalEfficiencyRecorder(): Promise<void> {
    if (this.executando) return;
    this.executando = true;

    const janela: JanelaTurno = obterJanelaTurnoAnterior();

    try {
      const resultado = await this.prisma.$transaction(
        async (tx: Prisma.TransactionClient): Promise<ColetaEficiencia> => {
          const estados = await this.findStatesActive(tx, janela);
          const jornada = await this.findWorkingHoursCounter(tx, janela);
          const penalidades = await this.findPenaltyCounter(tx, janela);
          const alocacoes = await this.findAllocationCounter(tx, janela);
          const ocorrencias = await this.findOcorrenciaResumo(tx, janela);

          // universo de operadores: tudo que já apareceu + todos do turno
          const conjunto = new Set<string>();
          for (const e of estados) if (e.operadorId) conjunto.add(e.operadorId);
          for (const j of jornada) conjunto.add(j.operadorId);
          for (const p of penalidades) conjunto.add(p.operadorId);
          for (const a of alocacoes) conjunto.add(a.operadorId);
          for (const o of ocorrencias) conjunto.add(o.operadorId);
          for (const id of await this.operadoresDoTurno(tx, janela)) {
            conjunto.add(id);
          }

          const operadorIds = [...conjunto];

          const fluxos = await this.findFluxoAtividadeMedia(
            tx,
            janela,
            operadorIds,
          );
          const competencias = await this.findCompetenciaOperacionalCounter(
            tx,
            janela,
            operadorIds,
          );
          const tempoEmpresa = await this.findTempoEmpresa(
            tx,
            janela,
            operadorIds,
          );

          return {
            estados,
            jornada,
            penalidades,
            alocacoes,
            ocorrencias,
            fluxos,
            competencias,
            tempoEmpresa,
          };
        },
        { timeout: 60_000 },
      );

      const linhas = [...this.montarLinhas(resultado).values()];

      if (linhas.length === 0) {
        this.logger.debug(
          `[EFICIENCIA] ${janela.diaOperacional} ${janela.turno}: nenhum operador com dados.`,
        );
        return;
      }

      const contexto = await this.carregarContexto(janela, linhas);

      const resumo = await this.prisma.$transaction(
        async (tx: Prisma.TransactionClient) =>
          this.persistir(tx, linhas, janela, contexto),
        { timeout: 60_000 },
      );

      this.logger.log(
        `[EFICIENCIA] ${janela.diaOperacional} ${janela.turno} ` +
          `(folga escala ${contexto.values().next().value?.escalaDeFolga ?? '--'}): ` +
          `${resumo.gravadas} linha(s) gravada(s), ${resumo.ignoradas} ignorada(s)` +
          (resumo.negativas > 0
            ? `, ${resumo.negativas} com eficTotal negativo.`
            : '.'),
      );

      if (resumo.semDuracaoFalha > 0) {
        this.logger.warn(
          `[EFICIENCIA] ${resumo.semDuracaoFalha} operador(es) com ocorrência ` +
            `mas sem duracaoFalhaRegistrado em ${janela.diaOperacional} ${janela.turno}.`,
        );
      }

      if (resumo.semDuracaoAtividade > 0) {
        this.logger.warn(
          `[EFICIENCIA] ${resumo.semDuracaoAtividade} operador(es) com fluxo ` +
            `mas sem duracao em ${janela.diaOperacional} ${janela.turno}.`,
        );
      }

      if (resumo.semTempoEstado > 0) {
        this.logger.warn(
          `[EFICIENCIA] ${resumo.semTempoEstado} operador(es) sem tempo de estado ` +
            `em ${janela.diaOperacional} ${janela.turno} — base = 0, só pesos aplicados.`,
        );
      }
    } catch (error) {
      this.logger.error(
        `${TYPES_NOTICES.SERVICE_FAILURE} - operationalEfficiencyRecorder()`,
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.executando = false;
    }
  }

  private async carregarContexto(
    janela: JanelaTurno,
    linhas: LinhaEficiencia[],
  ): Promise<Map<string, ContextoColaborador>> {
    const mapa = new Map<string, ContextoColaborador>();
    const operadorIds = [...new Set(linhas.map((l) => l.operadorId))];
    if (operadorIds.length === 0) return mapa;

    const { escala: escalaDeFolga } = await this.geradorEscala.consultarEscala(
      janela.diaOperacional,
    );

    const usuarios = await this.prisma.usuario.findMany({
      where: { id: { in: operadorIds } },
      select: {
        id: true,
        escala: true,
        dispensaComoColaborador: {
          where: {
            status: true,
            situacaoDispensa: {
              in: [SituacaoDispensa.PENDENTE, SituacaoDispensa.EXECUCAO],
            },
            dataInicial: { lte: janela.fim },
            dataFinal: { gte: janela.inicio },
          },
          select: { id: true },
          take: 1,
        },
      },
    });

    for (const u of usuarios) {
      const emFolga =
        u.escala !== null &&
        escalaDeFolga !== null &&
        escalaDeFolga !== undefined &&
        u.escala === escalaDeFolga;

      const temDispensa = u.dispensaComoColaborador.length > 0;

      mapa.set(u.id, {
        operadorId: u.id,
        escala: u.escala,
        escalaDeFolga,
        emFolga,
        temDispensa,
        statusDispFolg: emFolga || temDispensa,
      });
    }

    const totalFolga = [...mapa.values()].filter((c) => c.emFolga).length;
    const totalDispensa = [...mapa.values()].filter(
      (c) => c.temDispensa,
    ).length;

    this.logger.debug(
      `[EFICIENCIA] escalaDeFolga=${escalaDeFolga} ` +
        `folga=${totalFolga} dispensa=${totalDispensa} total=${mapa.size}`,
    );

    return mapa;
  }

  private async persistir(
    tx: Prisma.TransactionClient,
    linhas: LinhaEficiencia[],
    janela: JanelaTurno,
    contexto: Map<string, ContextoColaborador>,
  ): Promise<{
    gravadas: number;
    ignoradas: number;
    negativas: number;
    semDuracaoFalha: number;
    semDuracaoAtividade: number;
    semTempoEstado: number;
  }> {
    let gravadas = 0;
    let ignoradas = 0;
    let negativas = 0;
    let semDuracaoFalha = 0;
    let semDuracaoAtividade = 0;
    let semTempoEstado = 0;

    for (const l of linhas) {
      const ctx = contexto.get(l.operadorId);

      if (!ctx) {
        ignoradas += 1;
        continue;
      }

      const tempoEstado =
        l.eficEstadoProduzindo + l.eficEstadoParada + l.eficEstadoFalha;

      if (!ctx.statusDispFolg && tempoEstado === 0) semTempoEstado += 1;
      if (l.qtdOcorrencia > 0 && l.eficTempoFalha === 0) semDuracaoFalha += 1;
      if (l.qtdFluxoOcorrencia > 0 && l.eficTempoAtividade === 0) {
        semDuracaoAtividade += 1;
      }

      const eficTotal = this.calcularTotal(l);
      if (eficTotal < 0) negativas += 1;

      const dados = {
        alocacaoId: l.alocacaoId,
        operadorId: l.operadorId,
        diaOperacional: janela.diaOperacional,
        turno: janela.turno,
        dataRegistro: janela.fim,

        qtdOcorrencia: l.qtdOcorrencia,
        qtdFluxoOcorrencia: l.qtdFluxoOcorrencia,

        // soma das durações em segundos dos estados
        eficProduzindo: l.eficEstadoProduzindo,
        eficParada: l.eficEstadoParada,
        eficFalha: l.eficEstadoFalha,

        // controle de jornada
        eficConforme: l.eficConforme,
        eficFalta: l.eficFalta,
        eficAtraso: l.eficAtraso,
        eficAntecipado: l.eficAntecipado,

        // penalidades
        eficOrientacao: l.eficOrientacao,
        eficAdvertencia: l.eficAdvertencia,
        eficSuspensao: l.eficSuspensao,

        // alocação
        eficRecusado: l.eficRecusado,
        eficAceito: l.eficAceito,

        // ocorrências — aqui vão as MÉDIAS
        eficErroFalha: l.eficErroFalha,
        eficTempoFalha: l.eficTempoFalha,
        eficTempoAtividade: l.eficTempoAtividade,

        eficOcorCausaOperRes: l.eficOcorCausaOperRes,
        eficOcorCausaMantRes: l.eficOcorCausaMantRes,
        eficOcorCausaQualRes: l.eficOcorCausaQualRes,

        eficOcorOper: l.eficOcorOper,
        eficOcorSup: l.eficOcorSup,
        eficOcorMan: l.eficOcorMan,

        eficCompOper: l.eficCompOper,
        eficTempEmp: l.eficTempEmp,

        // aceita negativo: Decimal(5,2) é numeric signed (-999,99..999,99)
        eficTotal,
        statusDispFolg: ctx.statusDispFolg,
        status: true,
      };

      await tx.eficienciaOperacional.upsert({
        where: {
          eficiencia_janela_unica: {
            operadorId: l.operadorId,
            diaOperacional: janela.diaOperacional,
            turno: janela.turno,
          },
        },
        create: dados,
        update: dados,
      });

      gravadas += 1;
    }

    return {
      gravadas,
      ignoradas,
      negativas,
      semDuracaoFalha,
      semDuracaoAtividade,
      semTempoEstado,
    };
  }

  private arredondar(valor: number): number {
    return Number(valor.toFixed(2));
  }

  private calcularTotal(l: LinhaEficiencia): number {
    const tempoMonitorado =
      l.eficEstadoProduzindo + l.eficEstadoParada + l.eficEstadoFalha;

    // 100% = 1 — sem multiplicar por 100
    const base =
      tempoMonitorado > 0 ? l.eficEstadoProduzindo / tempoMonitorado : 0;

    let total = base;

    total += l.eficFalta * PESOS.falta;
    total += l.eficSuspensao * PESOS.suspensao;
    total += l.eficAdvertencia * PESOS.advertencia;
    total += l.eficOrientacao * PESOS.orientacao;
    total += l.eficRecusado * PESOS.recusa;
    total += l.eficAceito * PESOS.aceite;
    total += l.eficCompOper * PESOS.competencia;
    total += l.eficOcorCausaOperRes * PESOS.causaOperacional;
    total += l.eficOcorOper * PESOS.resolucaoOperador;
    total += (l.eficTempEmp ?? 0) * PESOS.tempoEmpresa;

    if (l.eficTempoFalha > 0) {
      total +=
        l.eficTempoFalha <= LIMITE_TEMPO_FALHA
          ? PESOS.tempoFalhaBom
          : PESOS.tempoFalhaRuim;
    }

    if (l.eficTempoAtividade > 0) {
      total +=
        l.eficTempoAtividade <= LIMITE_TEMPO_ATIVIDADE
          ? PESOS.tempoAtividadeBom
          : PESOS.tempoAtividadeRuim;
    }

    return this.arredondar(total);
  }

  private criarLinha(
    operadorId: string,
    alocacaoId: string | null,
  ): LinhaEficiencia {
    return {
      operadorId,
      alocacaoId,
      qtdOcorrencia: 0,
      qtdFluxoOcorrencia: 0,
      eficEstadoProduzindo: 0,
      eficEstadoParada: 0,
      eficEstadoFalha: 0,
      eficAceito: 0,
      eficRecusado: 0,
      eficAtraso: 0,
      eficAntecipado: 0,
      eficConforme: 0,
      eficFalta: 0,
      eficOrientacao: 0,
      eficAdvertencia: 0,
      eficSuspensao: 0,
      eficCompOper: 0,
      eficTempEmp: null,
      eficErroFalha: 0,
      eficTempoFalha: 0,
      eficTempoAtividade: 0,
      eficOcorCausaOperRes: 0,
      eficOcorCausaMantRes: 0,
      eficOcorCausaQualRes: 0,
      eficOcorOper: 0,
      eficOcorSup: 0,
      eficOcorMan: 0,
      _somaDuracaoFalha: 0,
      _qtdComDuracaoFalha: 0,
      _somaSegundosAtividade: 0,
    };
  }

  private obterLinha(
    mapa: Map<string, LinhaEficiencia>,
    operadorId: string,
    alocacaoId: string | null,
  ): LinhaEficiencia {
    const existente = mapa.get(operadorId);

    if (existente) {
      if (existente.alocacaoId === null && alocacaoId !== null) {
        existente.alocacaoId = alocacaoId;
      }
      return existente;
    }

    const nova = this.criarLinha(operadorId, alocacaoId);
    mapa.set(operadorId, nova);
    return nova;
  }

  private montarLinhas(
    entrada: ColetaEficiencia,
  ): Map<string, LinhaEficiencia> {
    const mapa = new Map<string, LinhaEficiencia>();
    let semOperador = 0;

    /* ---- ESTADOS ATIVOS (soma de segundos) ---- */
    for (const e of entrada.estados) {
      if (!e.operadorId) {
        semOperador += 1;
        continue;
      }
      const linha = this.obterLinha(mapa, e.operadorId, e.alocacaoId);
      linha.eficEstadoProduzindo += e.contador.produzindo;
      linha.eficEstadoParada += e.contador.parada;
      linha.eficEstadoFalha += e.contador.falha;
    }

    /* ---- JORNADA ---- */
    for (const j of entrada.jornada) {
      const linha = this.obterLinha(mapa, j.operadorId, j.alocacaoId);
      linha.eficAtraso += j.contador.atraso;
      linha.eficAntecipado += j.contador.antecipado;
      linha.eficConforme += j.contador.conforme;
      linha.eficFalta += j.contador.faltas;
    }

    /* ---- PENALIDADES ---- */
    for (const p of entrada.penalidades) {
      const linha = this.obterLinha(mapa, p.operadorId, p.alocacaoId);
      linha.eficOrientacao += p.contador.orientacao;
      linha.eficAdvertencia += p.contador.advertencia;
      linha.eficSuspensao += p.contador.suspensao;
    }

    /* ---- ALOCAÇÃO ---- */
    for (const a of entrada.alocacoes) {
      const linha = this.obterLinha(mapa, a.operadorId, a.alocacaoId);
      linha.eficAceito += a.contador.aceito;
      linha.eficRecusado += a.contador.recusado;
    }

    /* ---- OCORRÊNCIAS (acumula, não atribui) ---- */
    for (const o of entrada.ocorrencias) {
      const linha = this.obterLinha(mapa, o.operadorId, o.alocacaoId);
      linha.qtdOcorrencia += o.qtdOcorrencia;
      linha.eficOcorCausaOperRes += o.causaOperacional;
      linha.eficOcorCausaMantRes += o.causaManutencao;
      linha.eficOcorCausaQualRes += o.causaQualidade;
      linha.eficOcorOper += o.resolvidoOperador;
      linha.eficOcorSup += o.resolvidoSupervisao;
      linha.eficOcorMan += o.resolvidoManutencao;
      linha._somaDuracaoFalha += o.somaDuracaoFalha;
      linha._qtdComDuracaoFalha += o.qtdComDuracaoFalha;
    }

    /* ---- FLUXO DE OCORRÊNCIA (acumula) ---- */
    for (const f of entrada.fluxos) {
      const linha = this.obterLinha(mapa, f.operadorId, f.alocacaoId);
      linha.qtdFluxoOcorrencia += f.qtdFluxo;
      linha._somaSegundosAtividade += f.somaSegundos;
    }

    /* ---- COMPETÊNCIA OPERACIONAL ---- */
    for (const c of entrada.competencias) {
      const linha = this.obterLinha(mapa, c.operadorId, c.alocacaoId);
      linha.eficCompOper = c.contador.total;
    }

    /* ---- TEMPO DE EMPRESA ---- */
    for (const t of entrada.tempoEmpresa) {
      const linha = this.obterLinha(mapa, t.operadorId, t.alocacaoId);
      linha.eficTempEmp = t.anos;
    }

    /* ---- MÉDIAS calculadas UMA vez sobre o total acumulado ---- */
    for (const linha of mapa.values()) {
      linha.eficTempoFalha =
        linha._qtdComDuracaoFalha > 0
          ? Math.round(linha._somaDuracaoFalha / linha._qtdComDuracaoFalha)
          : 0;

      linha.eficTempoAtividade =
        linha.qtdFluxoOcorrencia > 0
          ? Math.round(linha._somaSegundosAtividade / linha.qtdFluxoOcorrencia)
          : 0;
    }

    if (semOperador > 0) {
      this.logger.warn(
        `[EFICIENCIA] ${semOperador} alocação(ões) sem operador ignorada(s)`,
      );
    }

    return mapa;
  }

  private async operadoresDoTurno(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
  ): Promise<string[]> {
    const usuarios = await tx.usuario.findMany({
      where: { turno: janela.turno, status: true, dataDesligamento: null },
      select: { id: true },
      orderBy: { cracha: 'asc' },
    });

    return usuarios.map((u) => u.id);
  }

  private async mapaAlocacaoPorOperador(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
  ): Promise<Map<string, string>> {
    const alocacoes = await tx.alocacaoOperacional.findMany({
      where: { turno: janela.turno, status: true, operadorId: { not: null } },
      select: { id: true, codigo: true, operadorId: true },
      orderBy: { codigo: 'asc' },
    });

    const mapa = new Map<string, string>();

    for (const a of alocacoes) {
      if (!a.operadorId) continue;
      if (!mapa.has(a.operadorId)) mapa.set(a.operadorId, a.id);
    }

    return mapa;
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

  private classificarCausa(
    tipo: unknown,
  ): 'operacional' | 'manutencao' | 'qualidade' | 'naoClassificado' {
    const t = String(tipo ?? '').toUpperCase();
    if (t.includes('MANUT')) return 'manutencao';
    if (t.includes('QUALID')) return 'qualidade';
    if (t.includes('OPER')) return 'operacional';
    return 'naoClassificado';
  }

  private diferencaAnos(inicio: Date, fim: Date): number {
    let anos = fim.getFullYear() - inicio.getFullYear();
    let meses = fim.getMonth() - inicio.getMonth();

    if (fim.getDate() < inicio.getDate()) meses -= 1;

    if (meses < 0) {
      anos -= 1;
      meses += 12;
    }

    return Math.max(0, anos);
  }

  private async findStatesActive(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
    agora: Date = new Date(),
  ): Promise<EstadosAtivosContador[]> {
    const alocacoes = await tx.alocacaoOperacional.findMany({
      where: { status: true, turno: janela.turno },
      select: { id: true, operadorId: true },
      orderBy: { codigo: 'asc' },
    });

    const mapa = new Map<string, EstadosAtivosContador>(
      alocacoes.map((a) => [
        a.id,
        {
          alocacaoId: a.id,
          operadorId: a.operadorId ?? null,
          contador: { produzindo: 0, parada: 0, falha: 0 },
        },
      ]),
    );

    const obter = (alocacaoId: string): EstadosAtivosContador => {
      const existente = mapa.get(alocacaoId);
      if (existente) return existente;

      const novo: EstadosAtivosContador = {
        alocacaoId,
        operadorId: null,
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

    // statusSistema = true => estado gerado pelo sistema, NÃO conta
    const grupos = await tx.estadoAtivo.groupBy({
      by: ['alocacaoId', 'tipoEstado'],
      where: {
        ...daJanela,
        status: false,
        statusSistema: false,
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
        statusSistema: false,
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
  }

  private async findWorkingHoursCounter(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
  ): Promise<ControleJornadaContador[]> {
    const alocacaoPorOperador = await this.mapaAlocacaoPorOperador(tx, janela);

    const alocacoes = await tx.alocacaoOperacional.findMany({
      where: { turno: janela.turno, status: true },
      select: { operadorId: true },
      orderBy: { codigo: 'asc' },
    });

    const operadorIds: string[] = [];
    const vistos = new Set<string>();

    for (const a of alocacoes) {
      if (!a.operadorId || vistos.has(a.operadorId)) continue;
      vistos.add(a.operadorId);
      operadorIds.push(a.operadorId);
    }

    if (operadorIds.length === 0) return [];

    const mapa = new Map<string, ControleJornadaContador>(
      operadorIds.map((id) => [
        id,
        {
          operadorId: id,
          alocacaoId: alocacaoPorOperador.get(id) ?? null,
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
  }

  private async findPenaltyCounter(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
  ): Promise<PenalidadeContador[]> {
    const alocacaoPorOperador = await this.mapaAlocacaoPorOperador(tx, janela);

    const usuarios = await tx.usuario.findMany({
      where: { turno: janela.turno, status: true, dataDesligamento: null },
      select: { id: true },
      orderBy: { cracha: 'asc' },
    });

    if (usuarios.length === 0) return [];

    const mapa = new Map<string, PenalidadeContador>(
      usuarios.map((u) => [
        u.id,
        {
          operadorId: u.id,
          alocacaoId: alocacaoPorOperador.get(u.id) ?? null,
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
        l.contador.orientacao + l.contador.advertencia + l.contador.suspensao >
        0,
    );
  }

  private async findAllocationCounter(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
  ): Promise<AlocacaoContador[]> {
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
        id: true,
        codigo: true,
        operadorId: true,
        condicao: true,
        alocadoEm: true,
      },
      orderBy: [{ alocadoEm: 'desc' }, { codigo: 'desc' }],
    });

    if (alocacoes.length === 0) return [];

    const inicioTurnoMs = janela.inicio.getTime();
    const fimTurnoMs = janela.fim.getTime();
    const aceitoEnum = String(CondicaoAlocacao.ACEITO).toUpperCase();

    interface Acumulado {
      alocacaoId: string;
      aceito: number;
      recusado: number;
    }

    const mapa = new Map<string, Acumulado>();

    for (const a of alocacoes) {
      if (!a.operadorId) continue;

      const dataMs = a.alocadoEm?.getTime() ?? 0;
      const noTurno = dataMs >= inicioTurnoMs && dataMs < fimTurnoMs;
      const condicao = String(a.condicao ?? '').toUpperCase();

      const atual: Acumulado = mapa.get(a.operadorId) ?? {
        alocacaoId: a.id,
        aceito: 0,
        recusado: 0,
      };

      if (condicao === aceitoEnum) {
        atual.aceito += 1;
      } else if (condicao.includes('RECUS')) {
        if (noTurno) atual.recusado += 1;
      }

      mapa.set(a.operadorId, atual);
    }

    return [...mapa.entries()]
      .filter(([, v]) => v.aceito + v.recusado > 0)
      .map(([operadorId, v]) => ({
        operadorId,
        alocacaoId: v.alocacaoId,
        contador: { aceito: v.aceito, recusado: v.recusado },
      }));
  }

  private obterOcorrenciaResumo(
    mapa: Map<string, OcorrenciaResumoOperador>,
    operadorId: string,
    alocacaoId: string | null,
  ): OcorrenciaResumoOperador {
    const existente = mapa.get(operadorId);
    if (existente) return existente;

    const nova: OcorrenciaResumoOperador = {
      operadorId,
      alocacaoId,
      qtdOcorrencia: 0,
      qtdComDuracaoFalha: 0,
      somaDuracaoFalha: 0,
      causaOperacional: 0,
      causaManutencao: 0,
      causaQualidade: 0,
      resolvidoOperador: 0,
      resolvidoSupervisao: 0,
      resolvidoManutencao: 0,
    };

    mapa.set(operadorId, nova);
    return nova;
  }

  private async findOcorrenciaResumo(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
  ): Promise<OcorrenciaResumoOperador[]> {
    const alocacaoPorOperador = await this.mapaAlocacaoPorOperador(tx, janela);

    const ocorrencias = await tx.ocorrencia.findMany({
      where: {
        status: true,
        OR: [
          { dataInicial: { gte: janela.inicio, lt: janela.fim } },
          // a duração da falha pode ser registrada depois da abertura
          { dataFalhaRegistrado: { gte: janela.inicio, lt: janela.fim } },
        ],
      },
      select: {
        tipoOcorrencia: true,
        duracaoFalhaRegistrado: true,
        solucionadoId: true,
        solucionado: {
          select: { perfil: { select: { descricao: true } } },
        },
        fluxoOcorrencia: {
          where: { status: true, usuarioId: { not: null } },
          select: { usuarioId: true },
          orderBy: { codigo: 'asc' },
          take: 1,
        },
      },
    });

    const mapa = new Map<string, OcorrenciaResumoOperador>();
    let semRelator = 0;

    for (const o of ocorrencias) {
      const relatorId = o.fluxoOcorrencia[0]?.usuarioId ?? null;

      if (!relatorId) {
        semRelator += 1;
      } else {
        const linha = this.obterOcorrenciaResumo(
          mapa,
          relatorId,
          alocacaoPorOperador.get(relatorId) ?? null,
        );

        linha.qtdOcorrencia += 1;

        if (o.duracaoFalhaRegistrado !== null && o.duracaoFalhaRegistrado > 0) {
          linha.qtdComDuracaoFalha += 1;
          linha.somaDuracaoFalha += o.duracaoFalhaRegistrado;
        }

        const causa = this.classificarCausa(o.tipoOcorrencia);

        if (causa === 'operacional') linha.causaOperacional += 1;
        else if (causa === 'manutencao') linha.causaManutencao += 1;
        else if (causa === 'qualidade') linha.causaQualidade += 1;
      }

      if (!o.solucionadoId) continue;

      const alvo = this.obterOcorrenciaResumo(
        mapa,
        o.solucionadoId,
        alocacaoPorOperador.get(o.solucionadoId) ?? null,
      );

      const perfil = this.classificarPerfil(o.solucionado?.perfil?.descricao);

      if (perfil === 'operador') alvo.resolvidoOperador += 1;
      else if (perfil === 'supervisao') alvo.resolvidoSupervisao += 1;
      else if (perfil === 'manutencao') alvo.resolvidoManutencao += 1;
    }

    if (semRelator > 0) {
      this.logger.warn(
        `[OCORRENCIA] ${semRelator} ocorrência(s) sem usuário no fluxo em ` +
          `${janela.turno} (${janela.diaOperacional}) — não contabilizadas no tempo de falha.`,
      );
    }

    return [...mapa.values()];
  }

  private async findFluxoAtividadeMedia(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
    operadorIds: string[],
  ): Promise<FluxoAtividadeContador[]> {
    if (operadorIds.length === 0) return [];

    const alocacaoPorOperador = await this.mapaAlocacaoPorOperador(tx, janela);

    const fluxos = await tx.fluxoOcorrencia.findMany({
      where: {
        usuarioId: { in: operadorIds },
        status: true,
        condicaoFluxo: CondicaoFluxo.FINALIZADO,
        duracao: { gt: 0 },
        dataInicial: { gte: janela.inicio, lt: janela.fim },
      },
      select: { usuarioId: true, duracao: true },
    });

    const mapa = new Map<string, FluxoAtividadeContador>();

    for (const f of fluxos) {
      if (!f.usuarioId) continue;

      const linha: FluxoAtividadeContador = mapa.get(f.usuarioId) ?? {
        operadorId: f.usuarioId,
        alocacaoId: alocacaoPorOperador.get(f.usuarioId) ?? null,
        qtdFluxo: 0,
        somaSegundos: 0,
      };

      linha.qtdFluxo += 1;
      linha.somaSegundos += f.duracao ?? 0;

      mapa.set(f.usuarioId, linha);
    }

    return [...mapa.values()];
  }

  private async findCompetenciaOperacionalCounter(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
    operadorIds: string[],
  ): Promise<CompetenciaOperacionalContador[]> {
    if (operadorIds.length === 0) return [];

    const alocacaoPorOperador = await this.mapaAlocacaoPorOperador(tx, janela);

    const grupos = await tx.competenciaOperacional.groupBy({
      by: ['operadorId'],
      where: { operadorId: { in: operadorIds }, status: true },
      _count: { _all: true },
    });

    return grupos.map((g) => ({
      operadorId: g.operadorId,
      alocacaoId: alocacaoPorOperador.get(g.operadorId) ?? null,
      contador: { total: g._count._all },
    }));
  }

  private async findTempoEmpresa(
    tx: Prisma.TransactionClient,
    janela: JanelaTurno,
    operadorIds: string[],
  ): Promise<TempoEmpresaContador[]> {
    if (operadorIds.length === 0) return [];

    const alocacaoPorOperador = await this.mapaAlocacaoPorOperador(tx, janela);

    const usuarios = await tx.usuario.findMany({
      where: { id: { in: operadorIds } },
      select: { id: true, dataAdmissao: true, dataDesligamento: true },
      orderBy: { cracha: 'asc' },
    });

    const resultado: TempoEmpresaContador[] = [];
    let semAdmissao = 0;

    for (const u of usuarios) {
      if (u.dataAdmissao === null) {
        semAdmissao += 1;
        continue;
      }

      const referencia = u.dataDesligamento ?? new Date();

      resultado.push({
        operadorId: u.id,
        alocacaoId: alocacaoPorOperador.get(u.id) ?? null,
        anos: this.diferencaAnos(u.dataAdmissao, referencia),
      });
    }

    if (semAdmissao > 0) {
      this.logger.warn(
        `[TEMPO_EMPRESA] ${semAdmissao} usuário(s) sem dataAdmissao no ` +
          `turno ${janela.turno} (${janela.diaOperacional})`,
      );
    }

    return resultado;
  }
}
