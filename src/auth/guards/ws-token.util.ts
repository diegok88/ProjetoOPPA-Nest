import type { Socket } from 'socket.io';

const COOKIE_JWT = 'jwt';

export function extrairTokenDoSocket(client: Socket): string | null {
  const doAuth = client.handshake.auth?.token;
  if (typeof doAuth === 'string' && doAuth.trim()) return doAuth.trim();

  const header = client.handshake.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7).trim();

  const cabecalho = client.handshake.headers.cookie;
  if (!cabecalho) return null;

  for (const parte of cabecalho.split(';')) {
    const igual = parte.indexOf('=');
    if (igual < 0) continue;
    if (parte.slice(0, igual).trim() !== COOKIE_JWT) continue;

    const valor = parte.slice(igual + 1).trim();
    try {
      return decodeURIComponent(valor.replace(/^"|"$/g, ''));
    } catch {
      return valor;
    }
  }

  return null;
}
