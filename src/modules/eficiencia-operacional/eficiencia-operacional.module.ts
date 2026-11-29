import { forwardRef, Module } from '@nestjs/common';
import { EficienciaOperacionalService } from './eficiencia-operacional.service';
import { EficienciaOperacionalController } from './eficiencia-operacional.controller';
import { PerfilModule } from '../perfil/perfil.module';

@Module({
  imports: [forwardRef(() => PerfilModule)],
  controllers: [EficienciaOperacionalController],
  providers: [EficienciaOperacionalService],
  exports: [EficienciaOperacionalService],
})
export class EficienciaOperacionalModule {}
