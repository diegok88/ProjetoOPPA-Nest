import { Module } from '@nestjs/common';
import { PenalidadesScheduleService } from './penalidades-schedule.service';
import { DispensasScheduleService } from './dispensas-schedule.service';
import { AlocacaoScheduleService } from './alocacao-schedule.service';
import { GeradorEscalaModule } from '@/modules/gerador-escala/gerador-escala.module';
import { ControleJornadaScheduleService } from './controle-jornada.schedule';
import { GeradorTurnoModule } from '@/modules/gerador-turno/gerador-turno.module';
import { EstadoAtivoScheduleService } from './estado-ativo.schedule';
import { EstadoAtivoModule } from '@/web-socket/estado-ativo/estado-ativo.module';
import { EficienciaOperacionalScheduleService } from './eficiencia-operacional.schedule';

@Module({
  imports: [GeradorEscalaModule, GeradorTurnoModule, EstadoAtivoModule],
  providers: [
    PenalidadesScheduleService,
    DispensasScheduleService,
    AlocacaoScheduleService,
    ControleJornadaScheduleService,
    EstadoAtivoScheduleService,
    EficienciaOperacionalScheduleService,
  ],
})
export class SchedulesModule {}
