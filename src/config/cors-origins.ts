const DEV_ORIGINS: string[] = [
  'http://localhost:4200',
  'http://localhost:4300',
  'http://localhost:4400',
  'http://localhost:5500',
  'http://127.0.0.1:5500',
  'https://localhost',
];

export const CORS_ORIGINS: string[] = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(',')
      .map((o) => o.trim())
      .filter(Boolean)
  : DEV_ORIGINS;
