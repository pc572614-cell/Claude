import type { Request, Response, NextFunction } from 'express';
import type { Role } from '../types/index.js';

const ROLE_RANK: Record<Role, number> = { Staff: 1, Manager: 2, Admin: 3 };

export function requireRole(minimum: Role) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const op = req.operator;
    if (!op) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (ROLE_RANK[op.role] < ROLE_RANK[minimum]) {
      res.status(403).json({ error: `${minimum} role or above required` });
      return;
    }
    next();
  };
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  requireRole('Admin')(req, res, next);
}

export function requireManager(req: Request, res: Response, next: NextFunction): void {
  requireRole('Manager')(req, res, next);
}
