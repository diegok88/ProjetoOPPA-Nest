import {
  TurnoVigente,
  FAIXAS_TURNO,
  FUSO_REFERENCIA,
  obterTurnoVigente,
  obterFaixaTurno,
} from '@/modules/gerador-turno/anexos/turno.util';

export interface JanelaTurno {
  turno: TurnoVigente;
  inicio: Date; // inclusivo
  fim: Date; // exclusivo
  diaOperacional: string; // 'YYYY-MM-DD' do dia em que o turno começou
}

const HORA_MS = 3_600_000;
const DURACAO_TURNO_MS = 8 * HORA_MS;

/** Turno imediatamente anterior, pela ordem de FAIXAS_TURNO. */
export function obterTurnoAnterior(turno: TurnoVigente): TurnoVigente {
  const i = FAIXAS_TURNO.findIndex((f) => f.turno === turno);
  const anterior = (i - 1 + FAIXAS_TURNO.length) % FAIXAS_TURNO.length;
  return FAIXAS_TURNO[anterior].turno;
}

/** 'YYYY-MM-DD' do dia civil em Brasília. */
export function diaBrasilia(data: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO_REFERENCIA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(data);
}

/** Hora cheia (0-23) do instante, no fuso de referência. */
export function horaBrasilia(data: Date): number {
  return Number(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: FUSO_REFERENCIA,
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(data),
  );
}

/**
 * Instante exato em Brasília, a partir do dia civil e de uma hora cheia.
 * Aceita hora negativa ou acima de 24 para deslocar dias.
 * Brasília é UTC-3 fixo desde 2019 (sem horário de verão).
 */
export function instanteBrasilia(dia: string, hora: number): Date {
  const [ano, mes, d] = dia.split('-').map(Number);
  const meiaNoiteLocalEmUtc = Date.UTC(ano, mes - 1, d, 3, 0, 0, 0);
  return new Date(meiaNoiteLocalEmUtc + hora * HORA_MS);
}

/**
 * Instante oficial em que o turno vigente começou.
 * Âncora das duas janelas — muda a perspectiva, não o cálculo.
 * O ajuste de -24h cobre a virada: às 02:00 o turno da NOITE começou ontem 22:00.
 */
function inicioDoTurnoVigente(referencia: Date): Date {
  const turnoAtual = obterTurnoVigente(referencia);
  const horaInicioAtual = obterFaixaTurno(turnoAtual).inicio;
  const diaRef = diaBrasilia(referencia);

  let inicio = instanteBrasilia(diaRef, horaInicioAtual);
  if (inicio.getTime() > referencia.getTime()) {
    inicio = instanteBrasilia(diaRef, horaInicioAtual - 24);
  }
  return inicio;
}

/**
 * Janela do turno em curso, ancorada no início oficial do turno.
 * Usada para ABRIR o novo ciclo de estados.
 */
export function obterJanelaTurnoAtual(
  referencia: Date = new Date(),
): JanelaTurno {
  const inicio = inicioDoTurnoVigente(referencia);

  return {
    turno: obterTurnoVigente(referencia),
    inicio,
    fim: new Date(inicio.getTime() + DURACAO_TURNO_MS),
    diaOperacional: diaBrasilia(inicio),
  };
}

/**
 * Janela do turno que acabou de encerrar, ancorada no início do turno vigente.
 * Robusto a execuções atrasadas: sempre fecha no horário oficial, não no do job.
 */
export function obterJanelaTurnoAnterior(
  referencia: Date = new Date(),
): JanelaTurno {
  const inicioAtual = inicioDoTurnoVigente(referencia);
  const inicio = new Date(inicioAtual.getTime() - DURACAO_TURNO_MS);

  return {
    turno: obterTurnoAnterior(obterTurnoVigente(referencia)),
    inicio,
    fim: inicioAtual,
    diaOperacional: diaBrasilia(inicio),
  };
}
