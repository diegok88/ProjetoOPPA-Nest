import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  CondicaoAlocacao,
  CondicaoOcorrencia,
  Prisma,
  SituacaoAlocacao,
  TipoEstadoAtivo,
  TipoTurno,
} from '@/generated/prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { TenantContextService } from '@/auth/tenant-context/tenant-context.service';
import { GeradorTurnoService } from '@/modules/gerador-turno/gerador-turno.service';
import { AlocacaoService } from '@/modules/alocacao/alocacao.service';
import { TagAtivoService } from '@/modules/tag-ativo/tag-ativo.service';
import { TYPES_NOTICES } from '@/utils/types-notices.cosnt';
import { CreateEstadoAtivoDto } from './dto/create-estado-ativo.dto';
import { UpdateEstadoAtivoDto } from './dto/update-estado-ativo.dto';
import { QueryEstadoAtivoFilterDto } from './dto/query-estado-ativo.dto';
import type {
  EstadoAtivo,
  EstadoAtivoListagem,
  EstadoAtivoRelacao,
} from './entities/estado-ativo.entity';
import type { PaginatedResponse } from '@/interfaces/paginator.interface';
import { QueryAlocacaoOperacionalFilterDto } from '@/modules/alocacao/dto/query-alocacao.dto';
import { OcorrenciaService } from '@/modules/ocorrencia/ocorrencia.service';
import { QueryOcorrenciaFilterDto } from '@/modules/ocorrencia/dto/query-ocorrencia.dto';
import { QueryTagAtivoFilterDto } from '@/modules/tag-ativo/dto/query-tag-ativo.dto';

export interface EstadoTrocadoEvent {
  ativo: string; // tagAtivoId
  anterior: EstadoAtivo | null;
  atual: EstadoAtivo;
  setorId: string | null;
}

export interface CronometroTickEvent {
  ativo: string;
  id: string;
  tipoEstado: string;
  tempo: number;
  setorId: string | null;
}

export interface ResumoSetor {
  total: number;
  produzindo: number;
  parado: number;
  falha: number;
}

const INTERVALO_TICK_MS = 1000;

const DTO = {
  OCORRENCIA_QUERY_A: (
    tagAtivo: string,
    dataInicial: Date,
  ): QueryOcorrenciaFilterDto => ({
    tagAtivoId: tagAtivo,
    dataInicial: dataInicial,
    condicaoOcorrencia: CondicaoOcorrencia.EXECUCAO,
    status: true,
  }),
  TAGATIVO_QUERY_A: (tagAtivo: string): QueryTagAtivoFilterDto => ({
    descricao: tagAtivo,
    status: true,
  }),
  ALOCACAO_QUERY_A: (
    turno: TipoTurno,
    tagAtivo: string,
  ): QueryAlocacaoOperacionalFilterDto => ({
    turno: turno,
    tagAtivoId: tagAtivo,
    condicao: CondicaoAlocacao.ACEITO,
    situacao: SituacaoAlocacao.ALOCADO,
    status: true,
    incluir: 'todos_relacoes',
  }),
};

@Injectable()
export class EstadoAtivoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger();

  private readonly contadores = new Map<string, NodeJS.Timeout>();

  private readonly setorPorTag = new Map<string, string | null>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantContext: TenantContextService,
    private readonly tagAtivoService: TagAtivoService,
    private readonly geradorTurnoService: GeradorTurnoService,
    private readonly alocOperService: AlocacaoService,
    private readonly ocorrenciaService: OcorrenciaService,
    private eventEmitter: EventEmitter2,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.reiniciarContadores();
  }

  onModuleDestroy(): void {
    for (const tagAtivoId of [...this.contadores.keys()]) {
      this.pararContador(tagAtivoId);
    }
  }

  async reiniciarContadores(): Promise<void> {
    const abertos = await this.prisma.client.estadoAtivo.findMany({
      where: { status: true },
      orderBy: { dataInicial: 'desc' },
      include: {
        tagAtivo: { include: { ativo: { select: { setorId: true } } } },
      },
    });

    const jaIniciados = new Set<string>();

    for (const estado of abertos) {
      if (jaIniciados.has(estado.tagAtivoId)) {
        this.logger.warn(
          `Ativo ${estado.tagAtivoId} com mais de um estado aberto (id ${estado.id})`,
        );
        continue;
      }

      jaIniciados.add(estado.tagAtivoId);

      const setorId = estado.tagAtivo?.ativo?.setorId ?? null;
      this.setorPorTag.set(estado.tagAtivoId, setorId);
      this.iniciarContador(estado, setorId);
    }

    this.logger.log(`${jaIniciados.size} contador(es) reiniciado(s)`);
  }

  async reiniciarContador(): Promise<{ mensagem: string }> {
    await this.reiniciarContadores();
    const mensagem = 'Contadores iniciados novamente!';
    this.logger.log(mensagem);
    return { mensagem };
  }

  iniciarContador(estado: EstadoAtivo, setorId?: string | null): void {
    this.pararContador(estado.tagAtivoId);

    const tiposValidos = Object.values(TipoEstadoAtivo).map((v) =>
      String(v).toUpperCase(),
    );
    const tipoEstado = String(estado.tipoEstado).toUpperCase();

    if (!tiposValidos.includes(tipoEstado)) {
      this.logger.warn(
        `TipoEstado ${tipoEstado} sem contador (ativo ${estado.tagAtivoId})`,
      );
      return;
    }

    const inicio = estado.dataInicial.getTime();

    const intervalo = setInterval(() => {
      const tick: CronometroTickEvent = {
        ativo: estado.tagAtivoId,
        id: estado.id,
        tipoEstado,
        tempo: Math.floor((Date.now() - inicio) / 1000),
        setorId: setorId ?? this.setorPorTag.get(estado.tagAtivoId) ?? null,
      };
      this.eventEmitter.emit('cronometro.tick', tick);
    }, INTERVALO_TICK_MS);

    this.contadores.set(estado.tagAtivoId, intervalo);

    this.logger.log(
      `Contador iniciado: ativo ${estado.tagAtivoId} (${tipoEstado}, desde ${estado.dataInicial.toISOString()})`,
    );
  }

  async finalizarContador(
    tagAtivoId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<EstadoAtivo | null> {
    this.logger.log(`Finalizando cronômetro: ${tagAtivoId}`);

    const client = tx ?? this.prisma.client;

    const abertos = await client.estadoAtivo.findMany({
      where: { tagAtivoId, status: true },
      orderBy: { dataInicial: 'desc' },
    });

    if (abertos.length === 0) return null;

    const agora = new Date();
    let ultimoFinalizado: EstadoAtivo | null = null;

    for (const aberto of abertos) {
      const duracao = Math.floor(
        (agora.getTime() - aberto.dataInicial.getTime()) / 1000,
      );

      const finalizado = await client.estadoAtivo.update({
        where: { id: aberto.id },
        data: { status: false, duracao, dataFinal: agora },
      });

      if (!ultimoFinalizado) ultimoFinalizado = finalizado;
    }

    return ultimoFinalizado;
  }

  pararContador(tagAtivoId: string): void {
    const intervalo = this.contadores.get(tagAtivoId);
    if (!intervalo) return;
    clearInterval(intervalo);
    this.contadores.delete(tagAtivoId);
  }

  async garantirContadorDoAtivo(
    tagAtivoId: string | null,
  ): Promise<EstadoAtivo | null> {
    if (!tagAtivoId) return null; // nunca consulta com null
    const estado = await this.buscarEstadoAtivoCliente(tagAtivoId);
    if (!estado) return null;

    const setorId = await this.obterSetorDoTag(tagAtivoId);
    this.iniciarContador(estado, setorId);

    return estado;
  }

  async obterSetorDoTag(tagAtivoId: string): Promise<string | null> {
    if (this.setorPorTag.has(tagAtivoId)) {
      return this.setorPorTag.get(tagAtivoId) ?? null;
    }

    const tag = await this.prisma.client.tagAtivo.findUnique({
      where: { id: tagAtivoId },
      select: { ativo: { select: { setorId: true } } },
    });

    const setorId = tag?.ativo?.setorId ?? null;
    this.setorPorTag.set(tagAtivoId, setorId);
    return setorId;
  }

  invalidarSetorDoTag(tagAtivoId: string): void {
    this.setorPorTag.delete(tagAtivoId);
  }

  async usuarioPodeVerSetor(
    usuarioId: string,
    setorId: string,
  ): Promise<boolean> {
    if (!usuarioId || !setorId) return false;

    const total = await this.prisma.client.competenciaSetorial.count({
      where: { colaboradorId: usuarioId, setorId, status: true },
    });

    return total > 0;
  }

  async listarEstadoAtivosPorSetor(
    setorId: string,
  ): Promise<EstadoAtivoListagem[]> {
    const lista = await this.prisma.client.estadoAtivo.findMany({
      where: { status: true, tagAtivo: { ativo: { setorId } } },
      orderBy: [{ tipoEstado: 'asc' }, { dataInicial: 'asc' }],
      include: await this.toAssembleInclude('todos_parcial'),
    });

    if (lista.length === 0) {
      this.logger.warn(TYPES_NOTICES.EMPTY_LIST);
    }

    return lista;
  }

  async resumoSetor(setorId: string): Promise<ResumoSetor> {
    const abertos = await this.prisma.client.estadoAtivo.findMany({
      where: { status: true, tagAtivo: { ativo: { setorId } } },
      select: { tipoEstado: true },
    });

    const resumo: ResumoSetor = {
      total: 0,
      produzindo: 0,
      parado: 0,
      falha: 0,
    };

    for (const estado of abertos) {
      const tipo = String(estado.tipoEstado).toUpperCase();
      resumo.total += 1;
      if (tipo === 'PRODUZINDO') resumo.produzindo += 1;
      if (tipo === 'PARADA') resumo.parado += 1;
      if (tipo === 'FALHA') resumo.falha += 1;
    }

    return resumo;
  }

  async buscarTagAtivoDoUsuario(userId: string): Promise<string | null> {
    const usuario = await this.prisma.client.usuario.findUnique({
      where: { id: userId },
      select: { tagAtivoId: true },
    });
    return usuario?.tagAtivoId ?? null;
  }

  async create(create: CreateEstadoAtivoDto) {
    try {
      const criarEstado = await this.prisma.client.$transaction(
        async (tx: Prisma.TransactionClient) => {
          const { tipoEstado, tagAtivo } = create;

          this.logger.debug(`Ativo ${tagAtivo} cadastrando estado...`);

          const queryT = DTO.TAGATIVO_QUERY_A(tagAtivo!);
          const tagAtivoAtual = await this.tagAtivoService.findOneQuery(
            queryT,
            tx,
          );

          if (!tagAtivoAtual) {
            this.logger.warn(`${TYPES_NOTICES.NOT_FOUND} - TagAtivoAtual`);
            throw new NotFoundException(
              `${TYPES_NOTICES.NOT_FOUND} - TagAtivoAtual`,
            );
          }

          const { id } = tagAtivoAtual;
          this.logger.debug(id);

          const dataAtual = new Date();
          const queryO = DTO.OCORRENCIA_QUERY_A(id, dataAtual);
          const ocorrencia = await this.ocorrenciaService.findOneFirst(
            queryO,
            tx,
          );

          if (ocorrencia) {
            this.logger.warn(TYPES_NOTICES.FIND_ONE);
            throw new ConflictException(
              `Tag Ativo id ${tagAtivo} possui ocorrência!`,
            );
          }

          const estadoAberto = await tx.estadoAtivo.findFirst({
            where: { tagAtivoId: id, status: true },
            orderBy: { dataInicial: 'desc' },
          });

          if (estadoAberto && estadoAberto.tipoEstado === tipoEstado) {
            this.logger.log(
              `Estado ${tipoEstado} já aberto no ativo ${id}; reenvio ignorado.`,
            );
            return {
              cronometroFinalizado: null,
              cronometroNovo: estadoAberto,
              repetido: true as const,
            };
          }

          const cronometroFinalizado = await this.finalizarContador(id, tx);

          const turnoAtual = await this.geradorTurnoService.getTurnoAtual();
          const queryA = DTO.ALOCACAO_QUERY_A(turnoAtual.turno, id!);

          const alocacaoAtual = await this.alocOperService.findOneAllocation(
            queryA,
            tx,
          );

          if (!alocacaoAtual) {
            this.logger.warn(`${TYPES_NOTICES.NOT_FOUND} - AlocaçãoAtual`);
            throw new NotFoundException(
              `${TYPES_NOTICES.NOT_FOUND} - AlocaçãoAtual`,
            );
          }

          let ocorrenciaId: string | null = null;
          if (create.tipoEstado === TipoEstadoAtivo.FALHA) {
            const ocorrencia = await this.ocorrenciaService.create({}, tx);
            ocorrenciaId = ocorrencia.id;
          }

          const cronometroNovo = await tx.estadoAtivo.create({
            data: {
              tagAtivoId: id,
              alocacaoId: alocacaoAtual.id,
              ocorrenciaId: ocorrenciaId,
              tipoEstado,
            },
          });

          return {
            cronometroFinalizado,
            cronometroNovo,
            repetido: false as const,
          };
        },
      );

      const setorId = await this.obterSetorDoTag(
        criarEstado.cronometroNovo.tagAtivoId,
      );

      this.iniciarContador(criarEstado.cronometroNovo, setorId);

      if (!criarEstado.repetido) {
        const payload: EstadoTrocadoEvent = {
          ativo: criarEstado.cronometroNovo.tagAtivoId,
          anterior: criarEstado.cronometroFinalizado,
          atual: criarEstado.cronometroNovo,
          setorId,
        };

        this.eventEmitter.emit('estado.trocado', payload);

        this.logger.log(
          `Estado ${create.tipoEstado} registrado no ativo ${payload.ativo} (setor ${setorId ?? '--'})`,
        );
      }

      return criarEstado;
    } catch (error) {
      this.logger.error(`${TYPES_NOTICES.SERVICE_FAILURE} - create()`, error);
      throw error;
    }
  }

  async buscarEstadoAtivoCliente(
    tagAtivoId: string,
  ): Promise<EstadoAtivo | null> {
    const estado = await this.prisma.client.estadoAtivo.findFirst({
      where: { tagAtivoId, status: true },
      orderBy: { dataInicial: 'desc' },
    });
    return estado ?? null;
  }

  async listarEstadoAtivos(): Promise<EstadoAtivoListagem[]> {
    const lista = await this.prisma.client.estadoAtivo.findMany({
      where: { status: true },
      orderBy: [{ tagAtivo: { descricao: 'asc' } }],
      include: await this.toAssembleInclude('todos_parcial'),
    });

    if (lista.length === 0) {
      this.logger.warn(TYPES_NOTICES.EMPTY_LIST);
    }

    return lista;
  }

  async historicoDoDiaAtual(
    tagAtivoId?: string,
  ): Promise<EstadoAtivoListagem[]> {
    const turnoAtual = await this.geradorTurnoService.getTurnoAtual();

    const inicio = new Date();
    inicio.setHours(0, 0, 0, 0);

    const fim = new Date();
    fim.setHours(23, 59, 59, 999);

    const condicao: Prisma.EstadoAtivoWhereInput = {
      status: false,
      dataFinal: { gte: inicio, lte: fim },
      alocacaoOperacional: { turno: turnoAtual.turno },
    };

    if (tagAtivoId) condicao.tagAtivoId = tagAtivoId;

    const historico = await this.prisma.client.estadoAtivo.findMany({
      where: condicao,
      orderBy: { dataFinal: 'desc' },
      take: 8,
      include: await this.toAssembleInclude('todos_parcial'),
    });

    if (historico.length === 0) {
      this.logger.log('Histórico do dia/turno vazio');
    }

    return historico;
  }

  private readonly allowedEstadoAtivoFields = [
    'id',
    'codigo',
    'alocacaoId',
    'tagAtivoId',
    'tipoEstado',
    'dataInicial',
    'dataFinal',
    'duracao',
    'status',
  ];

  private async buildSelect(
    campos?: string,
  ): Promise<Record<string, true> | undefined> {
    if (!campos) return undefined;

    const campoArray = campos.split(',').map((c) => c.trim());
    const selecaoObj: Record<string, true> = {};

    for (const campo of campoArray) {
      if (this.allowedEstadoAtivoFields.includes(campo)) {
        selecaoObj[campo] = true;
      }
    }

    return Object.keys(selecaoObj).length > 0 ? selecaoObj : undefined;
  }

  private async toAssembleCondicao(
    filtros: Omit<
      QueryEstadoAtivoFilterDto,
      | 'perfilId'
      | 'page'
      | 'size'
      | 'campos'
      | 'incluir'
      | 'ordenacao'
      | 'decisao'
    >,
    usuarioId: string,
  ): Promise<Prisma.EstadoAtivoWhereInput> {
    const condicao: Prisma.EstadoAtivoWhereInput = {};

    if (filtros.codigo) condicao.codigo = filtros.codigo;
    if (filtros.alocacaoId) condicao.alocacaoId = filtros.alocacaoId;
    if (filtros.tagAtivoId) condicao.tagAtivoId = filtros.tagAtivoId;
    if (filtros.tipoEstado) condicao.tipoEstado = filtros.tipoEstado;
    if (filtros.dataInicial) condicao.dataInicial = filtros.dataInicial;
    if (filtros.dataFinal) condicao.dataFinal = filtros.dataFinal;
    if (filtros.status !== undefined) condicao.status = filtros.status;

    if (filtros.usuarioId)
      condicao.alocacaoOperacional = { gestorId: filtros.usuarioId };

    /* Setor resolvido pela cadeia tagAtivo -> ativo -> setor */
    if (filtros.setorId)
      condicao.tagAtivo = { ativo: { setorId: filtros.setorId } };

    if (filtros.gestor) condicao.alocacaoOperacional = { gestorId: usuarioId };

    return condicao;
  }

  private async toAssembleOrderBy(
    ordenacao?: string,
  ): Promise<Prisma.EstadoAtivoOrderByWithRelationInput[]> {
    switch (ordenacao) {
      case 'filtrar':
        return [{ codigo: 'desc' }, { tipoEstado: 'asc' }];
      default:
        return [{ tagAtivo: { descricao: 'asc' } }];
    }
  }

  private async toAssembleInclude(
    incluir?: string,
  ): Promise<Prisma.EstadoAtivoInclude> {
    switch (incluir) {
      case 'todos_relacoes':
        return { tagAtivo: true, alocacaoOperacional: true };

      case 'todos_parcial':
        return {
          tagAtivo: {
            select: {
              id: true,
              codigo: true,
              descricao: true,
              ativo: {
                select: {
                  id: true,
                  descricao: true,
                  modelo: true,
                  setorId: true,
                },
              },
            },
          },
          alocacaoOperacional: {
            select: {
              operador: { select: { id: true, cracha: true, nome: true } },
              gestor: { select: { id: true, cracha: true, nome: true } },
            },
          },
        };

      default:
        return {
          tagAtivo: {
            select: {
              id: true,
              codigo: true,
              descricao: true,
              ativo: {
                select: {
                  id: true,
                  descricao: true,
                  modelo: true,
                  setorId: true,
                },
              },
            },
          },
          alocacaoOperacional: {
            select: {
              operador: { select: { id: true, cracha: true, nome: true } },
              gestor: { select: { id: true, cracha: true, nome: true } },
            },
          },
        };
    }
  }

  async findAll(
    query: QueryEstadoAtivoFilterDto,
    tx?: Prisma.TransactionClient,
  ): Promise<PaginatedResponse<EstadoAtivoListagem> | EstadoAtivoListagem[]> {
    try {
      const ctx = this.tenantContext.getStore()!;
      const client = tx ?? this.prisma.client;

      const {
        page = 1,
        size = 10,
        campos,
        incluir,
        ordenacao,
        ...filtros
      } = query;

      const condicao = await this.toAssembleCondicao(filtros, ctx.user);
      const selecao = await this.buildSelect(campos);

      let opcoes: Prisma.EstadoAtivoFindManyArgs = {};

      if (query.decisao === 'listar') {
        opcoes = {
          where: condicao,
          orderBy: await this.toAssembleOrderBy(ordenacao),
        };
      } else if (query.decisao === 'paginar') {
        opcoes = {
          where: condicao,
          orderBy: await this.toAssembleOrderBy(ordenacao),
          skip: (page - 1) * size,
          take: size,
        };
      }

      if (campos?.length) {
        opcoes.select = selecao;
      } else {
        opcoes.include = await this.toAssembleInclude(incluir);
      }

      const listar: EstadoAtivoListagem[] =
        await client.estadoAtivo.findMany(opcoes);

      if (listar.length === 0) {
        this.logger.warn(TYPES_NOTICES.EMPTY_LIST);
      }

      let retorno:
        | PaginatedResponse<EstadoAtivoListagem>
        | EstadoAtivoListagem[];

      if (query.decisao === 'paginar') {
        const total = await client.estadoAtivo.count({ where: condicao });
        retorno = { dados: listar, total, pagina: page, tamanho: size };
      } else {
        retorno = listar;
      }

      this.logger.log(TYPES_NOTICES.FIND_ALL);
      return retorno;
    } catch (error) {
      this.logger.log(TYPES_NOTICES.SERVICE_FAILURE, ' - findAll()');
      throw error;
    }
  }

  async counterEstados(tagAtivoId?: string): Promise<{
    total: number;
    produzindo: number;
    parado: number;
    falha: number;
  }> {
    const turnoAtual = await this.geradorTurnoService.getTurnoAtual();

    const inicio = new Date();
    inicio.setHours(0, 0, 0, 0);

    const fim = new Date();
    fim.setHours(23, 59, 59, 999);

    const condicao: Prisma.EstadoAtivoWhereInput = {
      status: false,
      dataFinal: { gte: inicio, lte: fim },
      alocacaoOperacional: { turno: turnoAtual.turno },
    };

    if (tagAtivoId) condicao.tagAtivoId = tagAtivoId;

    const grupos = await this.prisma.client.estadoAtivo.groupBy({
      by: ['tipoEstado'],
      where: condicao,
      _sum: { duracao: true },
    });

    const acumulado = new Map<string, number>();

    const somar = (tipo: unknown, segundos: number) => {
      const chave = String(tipo).toUpperCase();
      acumulado.set(chave, (acumulado.get(chave) ?? 0) + segundos);
    };

    for (const g of grupos) somar(g.tipoEstado, Number(g._sum.duracao) || 0);

    // Estado aberto: ainda não tem duracao/dataFinal no banco, calcula agora
    const abertos = await this.prisma.client.estadoAtivo.findMany({
      where: {
        status: true,
        ...(tagAtivoId ? { tagAtivoId } : {}),
        alocacaoOperacional: { turno: turnoAtual.turno },
      },
      select: { tagAtivoId: true, tipoEstado: true, dataInicial: true },
      orderBy: { dataInicial: 'desc' },
    });

    const agora = Date.now();
    const vistos = new Set<string>();

    for (const aberto of abertos) {
      if (vistos.has(aberto.tagAtivoId)) continue;
      vistos.add(aberto.tagAtivoId);

      const desde = Math.max(aberto.dataInicial.getTime(), inicio.getTime());
      somar(aberto.tipoEstado, Math.floor((agora - desde) / 1000));
    }

    const pegar = (tipo: string): number => acumulado.get(tipo) ?? 0;

    this.logger.log(
      `[counterEstados] ativo=${tagAtivoId ?? 'TODOS'} ` +
        `finalizados=${grupos.length} tipos ` +
        `abertos=${abertos.length} ` +
        `par=${pegar('PARADA')}s falha=${pegar('FALHA')}s`,
    );

    return {
      total: [...acumulado.values()].reduce((s, v) => s + v, 0),
      produzindo: pegar('PRODUZINDO'),
      parado: pegar('PARADA'),
      falha: pegar('FALHA'),
    };
  }

  async counterEstadosPorSetor(setorId: string): Promise<{
    total: number;
    produzindo: number;
    parado: number;
    falha: number;
  }> {
    const turnoAtual = await this.geradorTurnoService.getTurnoAtual();

    const inicio = new Date();
    inicio.setHours(0, 0, 0, 0);
    const fim = new Date();
    fim.setHours(23, 59, 59, 999);

    const grupos = await this.prisma.client.estadoAtivo.groupBy({
      by: ['tipoEstado'],
      where: {
        status: false,
        dataFinal: { gte: inicio, lte: fim },
        alocacaoOperacional: { turno: turnoAtual.turno },
        tagAtivo: { ativo: { setorId } },
      },
      _sum: { duracao: true },
    });

    const acumulado = new Map<string, number>();
    const somar = (tipo: unknown, segundos: number): void => {
      const chave = String(tipo).toUpperCase();
      acumulado.set(chave, (acumulado.get(chave) ?? 0) + segundos);
    };

    for (const g of grupos) somar(g.tipoEstado, Number(g._sum.duracao) || 0);

    const abertos = await this.prisma.client.estadoAtivo.findMany({
      where: {
        status: true,
        alocacaoOperacional: { turno: turnoAtual.turno },
        tagAtivo: { ativo: { setorId } },
      },
      select: { tagAtivoId: true, tipoEstado: true, dataInicial: true },
      orderBy: { dataInicial: 'desc' },
    });

    const agora = Date.now();
    const vistos = new Set<string>();

    for (const aberto of abertos) {
      if (vistos.has(aberto.tagAtivoId)) continue;
      vistos.add(aberto.tagAtivoId);

      const desde = Math.max(aberto.dataInicial.getTime(), inicio.getTime());
      somar(aberto.tipoEstado, Math.floor((agora - desde) / 1000));
    }

    const pegar = (tipo: string): number => acumulado.get(tipo) ?? 0;

    return {
      total: [...acumulado.values()].reduce((soma, v) => soma + v, 0),
      produzindo: pegar('PRODUZINDO'),
      parado: pegar('PARADA'),
      falha: pegar('FALHA'),
    };
  }

  async findOne(
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<EstadoAtivoRelacao> {
    try {
      const client = tx ?? this.prisma.client;

      const buscar = await client.estadoAtivo.findUnique({
        where: { id: id },
        include: {
          alocacaoOperacional: true,
          tagAtivo: true,
        },
      });

      if (!buscar) {
        this.logger.warn(TYPES_NOTICES.NOT_FOUND);
        throw new NotFoundException(TYPES_NOTICES.NOT_FOUND);
      }

      return buscar;
    } catch (error) {
      this.logger.log(TYPES_NOTICES.SERVICE_FAILURE, ' - findOne()');
      throw error;
    }
  }

  update(id: string, updateEstadoAtivoDto: UpdateEstadoAtivoDto) {
    return `This action updates a #${id} estadoAtivo`;
  }

  remove(id: string) {
    return `This action removes a #${id} estadoAtivo`;
  }
}
