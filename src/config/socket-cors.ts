import { resolveCorsOrigins } from './cors-origins';

export const socketCors = {
  origin: (
    origin: string | undefined,
    cb: (err: Error | null, allow?: boolean) => void,
  ) => {
    // clients não-browser (mobile Capacitor, health checks) não enviam Origin
    if (!origin) return cb(null, true);
    cb(null, resolveCorsOrigins().includes(origin));
  },
  credentials: true,
  methods: ['GET', 'POST'],
};
