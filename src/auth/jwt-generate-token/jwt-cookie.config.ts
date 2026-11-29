import type { CookieOptions } from 'express';

const isProd = process.env.NODE_ENV === 'production';

const baseCookie = (): CookieOptions => ({
  httpOnly: true,
  secure: isProd,
  sameSite: isProd ? 'none' : 'lax',
  path: '/',
});

export const getJwtCookieOptions = (): CookieOptions => ({
  ...baseCookie(),
  maxAge: 24 * 60 * 60 * 1000,
});

export const getJwtClearCookieOptions = (): CookieOptions => baseCookie();
