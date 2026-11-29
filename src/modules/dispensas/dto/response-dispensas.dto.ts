import { SituacaoDispensa, TipoDispensa } from '@/generated/prisma/enums';
import { Expose, Type } from 'class-transformer';

export class ResponseDispensaUsuarioDto {
  @Expose() id!: string;
  @Expose() nome!: string;
  @Expose() cracha!: number;
}

export class ResponseDispensaDto {
  @Expose() id!: string;
  @Expose() codigo!: number;
  @Expose() colaboradorId!: string;
  @Expose() gestorId!: string;
  @Expose() tipoDispensa!: TipoDispensa;
  @Expose() situacaoDispensa!: SituacaoDispensa;
  @Expose() dataInicial!: Date;
  @Expose() dataFinal!: Date;
  @Expose() status!: boolean;
}

export class ResponseDispensaRelacaoDto extends ResponseDispensaDto {
  @Expose()
  @Type(() => ResponseDispensaUsuarioDto)
  colaborador!: ResponseDispensaUsuarioDto;

  @Expose()
  @Type(() => ResponseDispensaUsuarioDto)
  gestor!: ResponseDispensaUsuarioDto;
}

export class ResponseDispensaContadorDto {
  @Expose() total!: number;
  @Expose() pendente!: number;
  @Expose() cancelada!: number;
  @Expose() execucao!: number;
  @Expose() finalizada!: number;
  @Expose() atestado!: number;
  @Expose() bancoDeHoras!: number;
  @Expose() ferias!: number;
}

export class ResponseAlertDispensaDto {
  @Expose() penalidade!: number;
  @Expose() dispensa!: number;
}
