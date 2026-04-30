import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import type { AuthPayload } from '../types/index.js';

const JWT_SECRET = process.env.EPOS_JWT_SECRET ?? 'hollywood-epos-dev-secret-change-in-production';
export const JWT_EXPIRES_IN = process.env.EPOS_JWT_EXPIRES_IN ?? '12h';

export function signToken(payload: Omit<AuthPayload, 'iat' | 'exp'>): string {
  // expiresIn accepts ms-style strings like '12h'; cast needed because env var is untyped
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN as `${number}${'s' | 'm' | 'h' | 'd'}` });
}

// Extends Express Request with operator context
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      operator?: AuthPayload;
    }
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = header.slice(7);
  try {
    const payload = jwt.verify(token, JWT_SECRET) as AuthPayload;
    req.operator = payload;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function requireBackOffice(req: Request, res: Response, next: NextFunction): void {
  if (!req.operator?.backoffice_access) {
    res.status(403).json({ error: 'Back office access required' });
    return;
  }
  next();
}
