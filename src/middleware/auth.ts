import type { NextFunction, Request, Response } from 'express';
import {
  clearSessionCookie,
  getRawSessionTokenFromRequest,
  getSessionUserByToken,
  verifySameOriginForMutation,
  type SafeUser,
} from '../server/services/authService.ts';
import { classifyMongoError, MongoConfigError } from '../server/db/mongo.ts';

export interface AuthRequest extends Request {
  user?: SafeUser;
  sessionToken?: string;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  if (!verifySameOriginForMutation(req)) {
    res.status(403).json({ error: 'Forbidden: Cross-origin request rejected.' });
    return;
  }

  const token = getRawSessionTokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Please sign in to continue.' });
    return;
  }

  try {
    const user = await getSessionUserByToken(token);
    if (!user) {
      clearSessionCookie(req, res);
      res.status(401).json({ error: 'Unauthorized: Invalid or expired session.' });
      return;
    }

    req.user = user;
    req.sessionToken = token;
    next();
  } catch (error) {
    if (error instanceof MongoConfigError) {
      res.status(503).json({ error: error.message });
      return;
    }
    console.error('Session authentication failed:', classifyMongoError(error));
    res.status(503).json({ error: classifyMongoError(error) });
  }
};
