const DEV_ORIGINS: string[] = [
  // WebView Capacitor — SEM porta
  'http://localhost',
  'https://localhost',
  'capacitor://localhost',

  // dev web
  'http://localhost:4200',
  'http://localhost:4300',
  'http://localhost:4400',
  'http://localhost:5500',
  'http://127.0.0.1:5500',
];

export const CORS_ORIGINS: string[] = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(',')
      .map((o) => o.trim())
      .filter(Boolean)
  : DEV_ORIGINS;
