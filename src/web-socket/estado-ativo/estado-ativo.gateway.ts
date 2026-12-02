import {
  WebSocketGateway,
  SubscribeMessage,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketServer,
  ConnectedSocket,
} from '@nestjs/websockets';
import { CreateEstadoAtivoDto } from './dto/create-estado-ativo.dto';
import { UpdateEstadoAtivoDto } from './dto/update-estado-ativo.dto';
import { Server, Socket } from 'socket.io';
import { Logger, UseGuards } from '@nestjs/common';
import { CORS_ORIGINS } from '@/config/cors-origins';
import { WsJwtGuard } from '@/auth/guards/ws-jwt.guard';
import { WsRolesGuard } from '@/auth/guards/ws-roles.guard';
import { AuthSessionService } from '@/auth/guards/auth-session.service';
import { extrairTokenDoSocket } from '@/auth/guards/ws-token.util';
import { ROLES } from '@/auth/guards/roles.const';
import { Roles } from '@/auth/guards/roles.decorator';
import { OnEvent } from '@nestjs/event-emitter';
import { EstadoAtivoService } from './estado-ativo.service';
import type {
  CronometroTickEvent,
  EstadoTrocadoEvent,
} from './estado-ativo.service';
import type { AuthUser } from '@/auth/entities/auth-user.interface';
import type { EstadoAtivo } from './entities/estado-ativo.entity';
const SALA_SUPERVISAO = 'supervisao';
const PERFIS_SUPERVISAO: string[] = [ROLES.SUP1, ROLES.GER1, ROLES.ADN1];
const salaAtivo = (tagAtivoId: string): string => `ativo:${tagAtivoId}`;
const salaSetor = (setorId: string): string => `setor:${setorId}`;
export interface SetorPayload {
  setorId: string;
}
@WebSocketGateway({
  namespace: 'estado-ativo',
  cors: { origin: CORS_ORIGINS, credentials: true },
})
@UseGuards(WsJwtGuard, WsRolesGuard)
export class EstadoAtivoGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server!: Server;
  private readonly logger = new Logger(EstadoAtivoGateway.name);
  constructor(
    private readonly estadoAtivoService: EstadoAtivoService,
    private readonly session: AuthSessionService,
  ) {}
  async handleConnection(client: Socket): Promise<void> {
    const token = extrairTokenDoSocket(client);
    const nomesCookies = (client.handshake.headers.cookie ?? '')
      .split(';')
      .map((p) => p.split('=')[0]?.trim())
      .filter(Boolean);
    this.logger.log(
      `[WS] id=${client.id} auth=${!!client.handshake.auth?.token} ` +
        `bearer=${!!client.handshake.headers.authorization} ` +
        `cookies=[${nomesCookies.join(', ')}] ` +
        `token=${token ? `sim(${token.length})` : 'NÃO'}`,
    );
    const user = token ? await this.session.authenticateToken(token) : null;
    if (!user) {
      this.logger.warn(
        `Conexão recusada: ${client.id} — token ${token ? 'inválido' : 'ausente'}`,
      );
      client.disconnect(true);
      return;
    }
    const tagAtivoId = await this.estadoAtivoService.buscarTagAtivoDoUsuario(
      user.userId,
    );
    client.data.user = user;
    client.data.tagAtivoId = tagAtivoId;
    let estadoAtual: EstadoAtivo | null = null;
    if (tagAtivoId) {
      client.join(salaAtivo(tagAtivoId));
      estadoAtual =
        await this.estadoAtivoService.garantirContadorDoAtivo(tagAtivoId);
    }
    if (PERFIS_SUPERVISAO.includes(user.perfil)) {
      client.join(SALA_SUPERVISAO);
    }
    client.emit('ativoIdentificado', { ativo: tagAtivoId });
    if (estadoAtual) {
      client.emit('estadoAtivoAtual', estadoAtual);
      client.emit('cronometroTick', {
        ativo: estadoAtual.tagAtivoId,
        id: estadoAtual.id,
        tipoEstado: String(estadoAtual.tipoEstado).toUpperCase(),
        tempo: Math.floor(
          (Date.now() - estadoAtual.dataInicial.getTime()) / 1000,
        ),
        setorId: await this.estadoAtivoService.obterSetorDoTag(
          estadoAtual.tagAtivoId,
        ),
      });
      this.logger.log(
        `Estado atual enviado na conexão: ativo ${estadoAtual.tagAtivoId} ` +
          `(${String(estadoAtual.tipoEstado).toUpperCase()}, tempo decorrido ` +
          `${Math.floor((Date.now() - estadoAtual.dataInicial.getTime()) / 1000)}s)`,
      );
    }
    if (tagAtivoId) {
      const [historico, contador] = await Promise.all([
        this.estadoAtivoService.historicoDoDiaAtual(tagAtivoId),
        this.estadoAtivoService.counterEstados(tagAtivoId),
      ]);
      client.emit('historicoAtualizado', historico);
      client.emit('estadoContador', contador);
    }
    this.logger.log(
      `Cliente conectado: ${client.id} (${user.userId}) ativo=${tagAtivoId}`,
    );
  }
  handleDisconnect(client: Socket): void {
    this.logger.log(`Cliente desconectado: ${client.id}`);
  }
  @Roles(ROLES.DIS1)
  @SubscribeMessage('createEstadoAtivo')
  create(
    @ConnectedSocket() client: Socket,
    @MessageBody() dto: CreateEstadoAtivoDto,
  ) {
    const user = client.data.user as AuthUser;
    return this.estadoAtivoService.create(dto);
  }
  @Roles(ROLES.OPE1, ROLES.SUP1, ROLES.GER1, ROLES.ADN1)
  @SubscribeMessage('buscarEstadoAtivoCliente')
  async buscarEstadoAtivoCliente(@ConnectedSocket() client: Socket) {
    const tagAtivoId = client.data.tagAtivoId as string | null;
    if (!tagAtivoId) return null;
    return this.estadoAtivoService.garantirContadorDoAtivo(tagAtivoId);
  }
  @Roles(ROLES.OPE1, ROLES.SUP1, ROLES.GER1, ROLES.ADN1)
  @SubscribeMessage('listarEstadoAtivos')
  listarEstadoAtivos() {
    return this.estadoAtivoService.listarEstadoAtivos();
  }
  @Roles(ROLES.SUP1, ROLES.GER1, ROLES.ADN1)
  @SubscribeMessage('entrarSetor')
  async entrarSetor(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: SetorPayload,
  ) {
    const user = client.data.user as AuthUser;
    const setorId = payload?.setorId;
    if (!setorId) {
      client.emit('error_response', {
        errorCode: 'SETOR_INVALIDO',
        message: 'Setor não informado.',
      });
      return { ok: false as const };
    }
    const permitido = await this.estadoAtivoService.usuarioPodeVerSetor(
      user.userId,
      setorId,
    );
    if (!permitido) {
      this.logger.warn(`Acesso negado ao setor ${setorId} por ${user.userId}`);
      client.emit('error_response', {
        errorCode: 'SEM_COMPETENCIA',
        message: 'Você não tem competência sobre este setor.',
      });
      return { ok: false as const };
    }
    for (const sala of client.rooms) {
      if (sala.startsWith('setor:')) client.leave(sala);
    }
    client.join(salaSetor(setorId));
    const [lista, resumo] = await Promise.all([
      this.estadoAtivoService.listarEstadoAtivosPorSetor(setorId),
      this.estadoAtivoService.resumoSetor(setorId),
    ]);
    this.logger.log(
      `Gestor ${user.userId} entrou no setor ${setorId} (${lista.length} ativo(s))`,
    );
    return { ok: true as const, setorId, lista, resumo };
  }
  @Roles(ROLES.SUP1, ROLES.GER1, ROLES.ADN1)
  @SubscribeMessage('sairSetor')
  sairSetor(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: SetorPayload,
  ) {
    if (payload?.setorId) client.leave(salaSetor(payload.setorId));
    return { ok: true as const };
  }
  @Roles(ROLES.SUP1, ROLES.GER1, ROLES.ADN1)
  @SubscribeMessage('listarEstadoAtivosSetor')
  async listarEstadoAtivosSetor(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: SetorPayload,
  ) {
    const user = client.data.user as AuthUser;
    const setorId = payload?.setorId;
    if (!setorId) return [];
    const permitido = await this.estadoAtivoService.usuarioPodeVerSetor(
      user.userId,
      setorId,
    );
    if (!permitido) {
      client.emit('error_response', {
        errorCode: 'SEM_COMPETENCIA',
        message: 'Você não tem competência sobre este setor.',
      });
      return [];
    }
    return this.estadoAtivoService.listarEstadoAtivosPorSetor(setorId);
  }
  @Roles(ROLES.OPE1, ROLES.SUP1, ROLES.GER1, ROLES.ADN1)
  @SubscribeMessage('historicoEstadoAtivo')
  async historicoEstadoAtivo(@ConnectedSocket() client: Socket) {
    const tagAtivoId = client.data.tagAtivoId as string | null;
    return this.estadoAtivoService.historicoDoDiaAtual(tagAtivoId ?? undefined);
  }
  @Roles(ROLES.OPE1, ROLES.SUP1, ROLES.GER1, ROLES.ADN1)
  @SubscribeMessage('findAllEstadoAtivo')
  findAll(@ConnectedSocket() client: Socket, @MessageBody() setorId: string) {
    const user = client.data.user as AuthUser;
    return this.estadoAtivoService.findAll({
      usuarioId: user.userId,
      perfilId: user.perfil,
      setorId,
      status: true,
      incluir: 'todos_parcial',
      decisao: 'listar',
    });
  }
  @Roles(ROLES.SUP1, ROLES.GER1, ROLES.ADN1)
  @SubscribeMessage('buscarContadorSetor')
  async buscarContadorSetor(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: SetorPayload,
  ) {
    const user = client.data.user as AuthUser;
    const setorId = payload?.setorId;
    if (!setorId) return null;
    const permitido = await this.estadoAtivoService.usuarioPodeVerSetor(
      user.userId,
      setorId,
    );
    if (!permitido) {
      client.emit('error_response', {
        errorCode: 'SEM_COMPETENCIA',
        message: 'Você não tem competência sobre este setor.',
      });
      return null;
    }
    return this.estadoAtivoService.counterEstadosPorSetor(setorId);
  }
  @Roles(ROLES.TER1)
  @SubscribeMessage('buscarContadorEstado')
  async buscarContadorEstado(@ConnectedSocket() client: Socket) {
    const tagAtivoId = client.data.tagAtivoId as string | null;
    return this.estadoAtivoService.counterEstados(tagAtivoId ?? undefined);
  }
  @Roles(ROLES.OPE1, ROLES.SUP1, ROLES.GER1, ROLES.ADN1)
  @SubscribeMessage('findOneEstadoAtivo')
  findOne(@MessageBody() id: string) {
    return this.estadoAtivoService.findOne(id);
  }
  @Roles(ROLES.OPE1, ROLES.SUP1, ROLES.GER1, ROLES.ADN1)
  @SubscribeMessage('reiniciarContadorEstado')
  reiniciarContadorEstado() {
    return this.estadoAtivoService.reiniciarContador();
  }
  @Roles(ROLES.SUP1, ROLES.GER1, ROLES.ADN1)
  @SubscribeMessage('updateEstadoAtivo')
  update(@MessageBody() dto: UpdateEstadoAtivoDto) {
    return this.estadoAtivoService.update(dto.id, dto);
  }
  @Roles(ROLES.GER1, ROLES.ADN1)
  @SubscribeMessage('removeEstadoAtivo')
  remove(@MessageBody() id: string) {
    return this.estadoAtivoService.remove(id);
  }
  @OnEvent('estado.trocado')
  async onEstadoTrocado(payload: EstadoTrocadoEvent): Promise<void> {
    const salas = [salaAtivo(payload.ativo), SALA_SUPERVISAO];
    if (payload.setorId) salas.push(salaSetor(payload.setorId));
    this.server.to(salas).emit('estadoAtivoTrocado', payload);
    if (payload.setorId) {
      const resumo = await this.estadoAtivoService.resumoSetor(payload.setorId);
      this.server.to(salaSetor(payload.setorId)).emit('setorResumo', {
        setorId: payload.setorId,
        ...resumo,
      });
      const contadorSetor =
        await this.estadoAtivoService.counterEstadosPorSetor(payload.setorId);
      this.server.to(salaSetor(payload.setorId)).emit('setorContador', {
        setorId: payload.setorId,
        ...contadorSetor,
      });
    }
    const contadorAtivo = await this.estadoAtivoService.counterEstados(
      payload.ativo,
    );
    this.server
      .to(salaAtivo(payload.ativo))
      .emit('estadoContador', contadorAtivo);
    const contadorGeral = await this.estadoAtivoService.counterEstados();
    this.server.to(SALA_SUPERVISAO).emit('estadoContador', contadorGeral);
    const historicoAtivo = await this.estadoAtivoService.historicoDoDiaAtual(
      payload.ativo,
    );
    this.server
      .to(salaAtivo(payload.ativo))
      .emit('historicoAtualizado', historicoAtivo);
    const historicoGeral = await this.estadoAtivoService.historicoDoDiaAtual();
    this.server.to(SALA_SUPERVISAO).emit('historicoAtualizado', historicoGeral);
  }
  @OnEvent('cronometro.tick')
  onCronometroTick(payload: CronometroTickEvent): void {
    const salas = [salaAtivo(payload.ativo), SALA_SUPERVISAO];
    if (payload.setorId) salas.push(salaSetor(payload.setorId));
    this.server.to(salas).emit('cronometroTick', payload);
  }
  private contadorTimer: NodeJS.Timeout | null = null;
  private emitindoContador = false;
  afterInit(): void {
    this.contadorTimer = setInterval(
      () => void this.emitirContadores(),
      60_000,
    );
    this.contadorTimer.unref?.();
    this.logger.log('Ciclo do contador de estados iniciado (60s)');
  }
  private async emitirContadores(): Promise<void> {
    if (this.emitindoContador) {
      this.logger.warn(
        'Ciclo anterior do contador ainda em execução — pulando',
      );
      return;
    }
    this.emitindoContador = true;
    try {
      const [geral, salasAtivo] = await Promise.all([
        this.estadoAtivoService.counterEstados(),
        Promise.resolve(this.salasDeAtivo()),
      ]);
      this.server.to(SALA_SUPERVISAO).emit('estadoContador', geral);
      for (const { sala, tagAtivoId } of salasAtivo) {
        const contador =
          await this.estadoAtivoService.counterEstados(tagAtivoId);
        this.server.to(sala).emit('estadoContador', contador);
      }
      for (const setorId of this.salasDeSetor()) {
        const contadorSetor =
          await this.estadoAtivoService.counterEstadosPorSetor(setorId);
        this.server.to(salaSetor(setorId)).emit('setorContador', {
          setorId,
          ...contadorSetor,
        });
      }
    } catch (erro) {
      this.logger.error('Falha ao emitir contador de estados', erro);
    } finally {
      this.emitindoContador = false;
    }
  }
  private salasDeAtivo(): { sala: string; tagAtivoId: string }[] {
    const ns = this.server as unknown as {
      adapter?: { rooms?: Map<string, Set<string>> };
      sockets?: { adapter?: { rooms?: Map<string, Set<string>> } };
    };
    const rooms = ns.adapter?.rooms ?? ns.sockets?.adapter?.rooms;
    if (!rooms) return [];
    return [...rooms.keys()]
      .filter((sala) => sala.startsWith('ativo:'))
      .map((sala) => ({ sala, tagAtivoId: sala.slice('ativo:'.length) }));
  }
  private salasDeSetor(): string[] {
    const ns = this.server as unknown as {
      adapter?: { rooms?: Map<string, Set<string>> };
      sockets?: { adapter?: { rooms?: Map<string, Set<string>> } };
    };
    const rooms = ns.adapter?.rooms ?? ns.sockets?.adapter?.rooms;
    if (!rooms) return [];
    return [...rooms.keys()]
      .filter((sala) => sala.startsWith('setor:'))
      .map((sala) => sala.slice('setor:'.length));
  }
  onModuleDestroy(): void {
    if (this.contadorTimer) clearInterval(this.contadorTimer);
    this.contadorTimer = null;
  }
}
