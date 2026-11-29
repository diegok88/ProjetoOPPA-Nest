import {
  Body,
  Controller,
  Delete,
  Get,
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
  ResponseEficienciaOperacionalDto,
  ResponseEficienciaOperacionalPaginadaDto,
  ResponseEficienciaOperacionalRelacaoDto,
} from './dto/response-eficiencia-operacional.dto';

@Controller('eficiencia-operacional')
@UseGuards(HttpJwtGuard, HttpRolesGuard)
export class EficienciaOperacionalController {
  constructor(
    private readonly eficienciaOperacionalService: EficienciaOperacionalService,
  ) {}

  @Post()
  @Roles(ROLES.ASN1)
  async create(
    @Body() dto: CreateEficienciaOperacionalDto,
  ): Promise<ResponseEficienciaOperacionalDto> {
    const dado = await this.eficienciaOperacionalService.create(dto);
    return plainToInstance(ResponseEficienciaOperacionalDto, dado);
  }

  @Get('paginado')
  @Roles(ROLES.ASN1, ROLES.TER1)
  async findAllPagination(
    @Query() query: QueryEficienciaOperacionalFilterDto,
  ): Promise<ResponseEficienciaOperacionalPaginadaDto> {
    const dados =
      await this.eficienciaOperacionalService.findAllPagination(query);
    return plainToInstance(ResponseEficienciaOperacionalPaginadaDto, dados);
  }

  @Get('unico')
  @Roles(ROLES.ASN1, ROLES.TER1)
  async findOneFirst(
    @Query() query: QueryEficienciaOperacionalFilterDto,
  ): Promise<ResponseEficienciaOperacionalRelacaoDto> {
    const registro =
      await this.eficienciaOperacionalService.findOneFirst(query);
    return plainToInstance(ResponseEficienciaOperacionalRelacaoDto, registro);
  }

  @Get(':id')
  @Roles(ROLES.ASN1)
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ResponseEficienciaOperacionalRelacaoDto> {
    const dado = await this.eficienciaOperacionalService.findOne(id);
    return plainToInstance(ResponseEficienciaOperacionalRelacaoDto, dado);
  }

  @Patch(':id')
  @Roles(ROLES.ASN1, ROLES.TER1)
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateEficienciaOperacionalDto,
  ): Promise<ResponseEficienciaOperacionalDto> {
    const dado = await this.eficienciaOperacionalService.update(id, dto);
    return plainToInstance(ResponseEficienciaOperacionalDto, dado);
  }

  @Patch('deactive/:id')
  @Roles(ROLES.ASN1)
  async deactive(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ResponseEficienciaOperacionalDto> {
    const dado = await this.eficienciaOperacionalService.deactive(id);
    return plainToInstance(ResponseEficienciaOperacionalDto, dado);
  }

  @Delete(':id')
  @Roles(ROLES.ASN1)
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ResponseEficienciaOperacionalDto> {
    const dado = await this.eficienciaOperacionalService.remove(id);
    return plainToInstance(ResponseEficienciaOperacionalDto, dado);
  }
}
