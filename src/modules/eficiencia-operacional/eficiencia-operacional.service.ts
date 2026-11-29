import {
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';
import { CreateEficienciaOperacionalDto } from './dto/create-eficiencia-operacional.dto';
import { UpdateEficienciaOperacionalDto } from './dto/update-eficiencia-operacional.dto';
import { QueryEficienciaOperacionalFilterDto } from './dto/query-eficiencia-operacional.dto';
import {
  EficienciaOperacional,
  EficienciaOperacionalListagem,
  EficienciaOperacionalRelacao,
} from './entities/eficiencia-operacional.entity';
import { TYPES_NOTICES } from '@/utils/types-notices.cosnt';
import { Acao, Prisma } from '@/generated/prisma/client';

import { PaginatedResponse } from '@/interfaces/paginator.interface';
import {
  ConsultaConfig,
  ConsultaEficienciaOperacional,
  CONSULTAS,
  DESVIOS,
} from './entities/query-eficiencia-operacional.const';

const LIMITE_LISTA_COMPLETA = 100;

@Injectable()
export class EficienciaOperacionalService {
  private logger = new Logger(EficienciaOperacionalService.name);

  constructor(private readonly prisma: PrismaService) {}

  async create(
    create: CreateEficienciaOperacionalDto,
    tx?: Prisma.TransactionClient,
  ): Promise<EficienciaOperacional> {
    try {
      const client = tx ?? this.prisma.client;
      const criar = await client.eficienciaOperacional.create({
        data: { ...create },
      });
      this.logger.log(TYPES_NOTICES.CREATE);
      return criar;
    } catch (error) {
      this.logger.error(TYPES_NOTICES.SERVICE_FAILURE, ' - CREATE');
      throw error;
    }
  }

  private toAssembleCondicao(
    filtros: QueryEficienciaOperacionalFilterDto,
  ): Prisma.EficienciaOperacionalWhereInput {
    const condicao: Prisma.EficienciaOperacionalWhereInput = {};

    if (filtros.codigo) condicao.codigo = filtros.codigo;
    if (filtros.operadorId)
      condicao.alocacao = { operadorId: filtros.operadorId };

    if (filtros.dataInicial || filtros.dataFinal) {
      condicao.dataRegistro = {
        ...(filtros.dataInicial ? { gte: filtros.dataInicial } : {}),
        ...(filtros.dataFinal ? { lte: filtros.dataFinal } : {}),
      };
    }

    if (filtros.statusDispFolg !== undefined)
      condicao.statusDispFolg = filtros.statusDispFolg;
    if (filtros.status !== undefined) condicao.status = filtros.status;

    return condicao;
  }

  private resolverConfig(
    consulta?: ConsultaEficienciaOperacional,
  ): ConsultaConfig {
    return consulta ? CONSULTAS[consulta] : CONSULTAS.eficiencia_padrao;
  }

  private toAssembleQuery(
    query: QueryEficienciaOperacionalFilterDto,
  ): Prisma.EficienciaOperacionalFindManyArgs {
    const desvios = query.desvios ? DESVIOS[query.desvios]() : undefined;
    const filtros = this.toAssembleCondicao(query);

    return {
      ...this.resolverConfig(query.consulta),
      where: desvios ? { AND: [desvios, filtros] } : filtros,
    };
  }

  async findAllPagination(
    query: QueryEficienciaOperacionalFilterDto,
    tx?: Prisma.TransactionClient,
  ): Promise<PaginatedResponse<EficienciaOperacionalListagem>> {
    try {
      const client = tx ?? this.prisma.client;
      const pagina = query.page ?? 1;
      const tamanho = query.size ?? 10;
      const base = this.toAssembleQuery(query);

      const [listar, total] = await client.$transaction([
        client.eficienciaOperacional.findMany({
          ...base,
          skip: (pagina - 1) * tamanho,
          take: tamanho,
        }),
        client.eficienciaOperacional.count({ where: base.where }),
      ]);

      if (listar.length === 0) {
        this.logger.warn(TYPES_NOTICES.EMPTY_LIST);
      }
      this.logger.log(TYPES_NOTICES.FIND_ALL);

      return { dados: listar, total, pagina, tamanho };
    } catch (error) {
      this.logger.error(
        TYPES_NOTICES.SERVICE_FAILURE,
        ' - findAllPagination()',
      );
      throw error;
    }
  }

  async findAllList(
    query: QueryEficienciaOperacionalFilterDto,
    tx?: Prisma.TransactionClient,
  ): Promise<EficienciaOperacionalListagem[]> {
    try {
      const client = tx ?? this.prisma.client;
      const listar = await client.eficienciaOperacional.findMany({
        ...this.toAssembleQuery(query),
        take: LIMITE_LISTA_COMPLETA,
      });

      if (listar.length === 0) {
        this.logger.warn(TYPES_NOTICES.EMPTY_LIST);
      }
      this.logger.log(TYPES_NOTICES.FIND_ALL);

      return listar;
    } catch (error) {
      this.logger.error(TYPES_NOTICES.SERVICE_FAILURE, ' - findAllList()');
      throw error;
    }
  }

  async findOneFirst(
    query: QueryEficienciaOperacionalFilterDto,
    tx?: Prisma.TransactionClient,
  ): Promise<EficienciaOperacionalListagem | null> {
    try {
      const client = tx ?? this.prisma.client;
      const buscar = await client.eficienciaOperacional.findFirst(
        this.toAssembleQuery(query),
      );

      if (!buscar) {
        this.logger.warn(TYPES_NOTICES.NOT_FOUND);
      }
      this.logger.debug(buscar);

      return buscar;
    } catch (error) {
      this.logger.error(
        TYPES_NOTICES.SERVICE_FAILURE,
        ' - async findOneFirst()',
      );
      throw error;
    }
  }

  async findOne(
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<EficienciaOperacionalRelacao> {
    try {
      const client = tx ?? this.prisma.client;
      const buscar = await client.eficienciaOperacional.findUnique({
        where: { id },
        include: {
          operador: true,
        },
      });

      if (!buscar) {
        this.logger.warn(TYPES_NOTICES.NOT_FOUND);
        throw new NotFoundException(TYPES_NOTICES.NOT_FOUND);
      }

      return buscar;
    } catch (error) {
      this.logger.error(TYPES_NOTICES.SERVICE_FAILURE, ' - FINDONE');
      throw error;
    }
  }

  async update(
    id: string,
    update: UpdateEficienciaOperacionalDto,
  ): Promise<EficienciaOperacional> {
    try {
      const { alocacaoId, ...campos } = update;

      const atualizarEficiencia = await this.prisma.client.$transaction(
        async (tx: Prisma.TransactionClient) => {
          await this.findOne(id, tx);

          const dados: Prisma.EficienciaOperacionalUpdateInput = { ...campos };

          if (alocacaoId) {
            dados.alocacao = { connect: { id: alocacaoId } };
          }

          return tx.eficienciaOperacional.update({
            where: { id },
            data: dados,
          });
        },
      );

      this.logger.log(TYPES_NOTICES.UPDATE);
      return atualizarEficiencia;
    } catch (error) {
      this.logger.error(TYPES_NOTICES.SERVICE_FAILURE, ' - UPDATE');
      throw error;
    }
  }

  async deactive(id: string): Promise<EficienciaOperacional> {
    try {
      const inativarEficiencia = await this.prisma.client.$transaction(
        async (tx: any) => {
          const verificar = await this.findOne(id, tx);

          if (!verificar.status) {
            this.logger.warn(TYPES_NOTICES.IS_DEACTIVE);
            throw new UnauthorizedException(TYPES_NOTICES.IS_DEACTIVE);
          }

          return tx.eficienciaOperacional.update({
            where: { id },
            data: { status: false, _auditAction: Acao.DEACTIVATE },
          });
        },
      );

      this.logger.log(TYPES_NOTICES.DEACTIVE);
      return inativarEficiencia;
    } catch (error) {
      this.logger.error(TYPES_NOTICES.SERVICE_FAILURE, ' - DEACTIVE');
      throw error;
    }
  }

  async remove(id: string): Promise<EficienciaOperacional> {
    try {
      const removerEficiencia = await this.prisma.client.$transaction(
        async (tx: Prisma.TransactionClient) => {
          const verificar = await this.findOne(id, tx);

          if (verificar.status) {
            this.logger.warn(TYPES_NOTICES.UNAUTHORIZED);
            throw new UnauthorizedException(TYPES_NOTICES.UNAUTHORIZED);
          }

          return tx.eficienciaOperacional.delete({ where: { id } });
        },
      );

      this.logger.log(TYPES_NOTICES.DELETE);
      return removerEficiencia;
    } catch (error) {
      this.logger.error(TYPES_NOTICES.SERVICE_FAILURE, ' - REMOVE');
      throw error;
    }
  }
}
