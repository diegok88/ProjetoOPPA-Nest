import {
  Body,
  Controller,
  Delete,
  Get,
  Logger,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { EficienciaOperacionalService } from './eficiencia-operacional.service';
import { CreateEficienciaOperacionalDto } from './dto/create-eficiencia-operacional.dto';
import { UpdateEficienciaOperacionalDto } from './dto/update-eficiencia-operacional.dto';
import { QueryEficienciaOperacionalFilterDto } from './dto/query-eficiencia-operacional.dto';

import { ROLES } from '@/auth/guards/roles.const';
import { Roles } from '@/auth/guards/roles.decorator';
import { HttpJwtGuard } from '@/auth/guards/http-jwt.guard';
import { HttpRolesGuard } from '@/auth/guards/http-roles.guard';
import {
  ResponseEficienciaConsolidadaDto,
  ResponseEficienciaGestorTotalDto,
  ResponseEficienciaOperacionalDto,
  ResponseEficienciaOperacionalPaginadaDto,
  ResponseEficienciaOperacionalRelacaoDto,
  ResponseEficienciaOperadorResumoDto,
} from './dto/response-eficiencia-operacional.dto';

@Controller('eficiencia-operacional')
@UseGuards(HttpJwtGuard, HttpRolesGuard)
export class EficienciaOperacionalController {
  private readonly logger = new Logger(EficienciaOperacionalController.name);

  constructor(
    private readonly eficienciaOperacionalService: EficienciaOperacionalService,
  ) {}

  private numero(valor?: string): number | undefined {
    if (valor === undefined || valor === null || valor === '') return undefined;
    const convertido = Number(valor);
    return Number.isFinite(convertido) ? convertido : undefined;
  }

  private mapear<T>(classe: new () => unknown, dado: unknown): T {
    try {
      return plainToInstance(classe as new () => object, dado) as T;
    } catch (erro) {
      this.diagnosticar(classe.name, dado);
      this.logger.error(
        `FALHA_SERIALIZACAO em ${classe.name}: ` +
          (erro instanceof Error ? erro.message : String(erro)),
      );
      return dado as T;
    }
  }

  private diagnosticar(origem: string, dado: unknown): void {
    const raiz = dado as Record<string, unknown> | null;

    const amostra = Array.isArray(dado)
      ? dado[0]
      : Array.isArray(raiz?.dados)
        ? (raiz!.dados as unknown[])[0]
        : dado;

    const obj = (amostra ?? {}) as Record<string, unknown>;

    const mapa = Object.entries(obj)
      .map(([campo, valor]) => {
        const construtor =
          valor !== null && typeof valor === 'object'
            ? (valor as { constructor?: { name?: string } }).constructor
                ?.name ?? '?'
            : '-';
        return `${campo}=${typeof valor}:${construtor}`;
      })
      .join(' | ');

    this.logger.warn(`[DIAGNOSTICO ${origem}] ${mapa || '(vazio)'}`);
  }

  @Post()
  @Roles(ROLES.ASN1)
  async create(
    @Body() dto: CreateEficienciaOperacionalDto,
  ): Promise<ResponseEficienciaOperacionalDto> {
    const dado = await this.eficienciaOperacionalService.create(dto);
    return this.mapear<ResponseEficienciaOperacionalDto>(
      ResponseEficienciaOperacionalDto,
      dado,
    );
  }

  @Get('paginado')
  @Roles(ROLES.ASN1, ROLES.SUP1)
  async findAllPagination(
    @Query() query: QueryEficienciaOperacionalFilterDto,
  ): Promise<ResponseEficienciaOperacionalPaginadaDto> {
    const dados =
      await this.eficienciaOperacionalService.findAllPagination(query);
    return this.mapear<ResponseEficienciaOperacionalPaginadaDto>(
      ResponseEficienciaOperacionalPaginadaDto,
      dados,
    );
  }

  @Get('unico')
  @Roles(ROLES.ASN1, ROLES.SUP1)
  async findOneFirst(
    @Query() query: QueryEficienciaOperacionalFilterDto,
  ): Promise<ResponseEficienciaOperacionalRelacaoDto> {
    const registro =
      await this.eficienciaOperacionalService.findOneFirst(query);
    return this.mapear<ResponseEficienciaOperacionalRelacaoDto>(
      ResponseEficienciaOperacionalRelacaoDto,
      registro,
    );
  }

  @Get('consolidado/gestor/:gestorId/operadores') 
  @Roles(ROLES.ASN1, ROLES.SUP1)
  async resumoOperadoresDoGestor(
    @Param('gestorId', ParseUUIDPipe) gestorId: string,
    @Query('mes') mes?: string,
    @Query('ano') ano?: string,
  ): Promise<ResponseEficienciaOperadorResumoDto[]> {
    const dado =
      await this.eficienciaOperacionalService.resumoOperadoresDoGestor(
        gestorId,
        { mes: this.numero(mes), ano: this.numero(ano) },
      );

    return this.mapear<ResponseEficienciaOperadorResumoDto[]>(
      ResponseEficienciaOperadorResumoDto,
      dado,
    );
  }

  @Get('consolidado/gestor/:gestorId/total')
  @Roles(ROLES.ASN1, ROLES.SUP1)
  async consolidationTotalDoGestor(
    @Param('gestorId', ParseUUIDPipe) gestorId: string,
    @Query('mes') mes?: string,
    @Query('ano') ano?: string,
  ): Promise<ResponseEficienciaGestorTotalDto> {
    const dado =
      await this.eficienciaOperacionalService.consolidationTotalDoGestor(
        gestorId,
        { mes: this.numero(mes), ano: this.numero(ano) },
      );

    return this.mapear<ResponseEficienciaGestorTotalDto>(
      ResponseEficienciaGestorTotalDto,
      dado,
    );
  }

  @Get('consolidado/:operadorId')
  @Roles(ROLES.ASN1, ROLES.SUP1)
  async consolidationEfficiency(
    @Param('operadorId', ParseUUIDPipe) operadorId: string,
    @Query('mes') mes?: string,
    @Query('ano') ano?: string,
  ): Promise<ResponseEficienciaConsolidadaDto> {
    const dado =
      await this.eficienciaOperacionalService.consolidationEfficiency(
        operadorId,
        { mes: this.numero(mes), ano: this.numero(ano) },
      );

    return this.mapear<ResponseEficienciaConsolidadaDto>(
      ResponseEficienciaConsolidadaDto,
      dado,
    );
  }

  @Get(':id')
  @Roles(ROLES.ASN1)
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ResponseEficienciaOperacionalRelacaoDto> {
    const dado = await this.eficienciaOperacionalService.findOne(id);
    return this.mapear<ResponseEficienciaOperacionalRelacaoDto>(
      ResponseEficienciaOperacionalRelacaoDto,
      dado,
    );
  }

  @Patch(':id')
  @Roles(ROLES.ASN1, ROLES.TER1)
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEficienciaOperacionalDto,
  ): Promise<ResponseEficienciaOperacionalDto> {
    const dado = await this.eficienciaOperacionalService.update(id, dto);
    return this.mapear<ResponseEficienciaOperacionalDto>(
      ResponseEficienciaOperacionalDto,
      dado,
    );
  }

  @Patch('deactive/:id')
  @Roles(ROLES.ASN1)
  async deactive(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ResponseEficienciaOperacionalDto> {
    const dado = await this.eficienciaOperacionalService.deactive(id);
    return this.mapear<ResponseEficienciaOperacionalDto>(
      ResponseEficienciaOperacionalDto,
      dado,
    );
  }

  @Delete(':id')
  @Roles(ROLES.ASN1)
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ResponseEficienciaOperacionalDto> {
    const dado = await this.eficienciaOperacionalService.remove(id);
    return this.mapear<ResponseEficienciaOperacionalDto>(
      ResponseEficienciaOperacionalDto,
      dado,
    );
  }
}
