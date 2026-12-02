// const DEV_ORIGINS: string[] = [
//   // WebView Capacitor — SEM porta
//   'http://localhost',
//   'https://localhost',
//   'capacitor://localhost',

//   // dev web
//   'http://localhost:4200',
//   'http://localhost:4300',
//   'http://localhost:4400',
//   'http://localhost:5500',
//   'http://127.0.0.1:5500',
// ];

// export const CORS_ORIGINS: string[] = process.env.CORS_ORIGINS
//   ? process.env.CORS_ORIGINS.split(',')
//       .map((o) => o.trim())
//       .filter(Boolean)
//   : DEV_ORIGINS;

const DEV_ORIGINS: string[] = [
  'http://localhost',
  'https://localhost',
  'capacitor://localhost',
  'http://localhost:4200',
  'http://localhost:4300',
  'http://localhost:4400',
  'http://localhost:5500',
  'http://127.0.0.1:5500',
];

const PROD_ORIGINS: string[] = ['https://projeto-oppa.onrender.com'];

const parseOrigins = (value?: string): string[] =>
  (value ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

export const isProduction = (): boolean =>
  process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';

export function resolveCorsOrigins(): string[] {
  const fromEnv = parseOrigins(process.env.CORS_ORIGINS);
  const base = isProduction() ? PROD_ORIGINS : DEV_ORIGINS;
  return [...new Set([...base, ...fromEnv])];
}
