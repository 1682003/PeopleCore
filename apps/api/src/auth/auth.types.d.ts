export interface AuthContext {
  userId: string;
  organizationId: string;
  sessionId: string;
  role: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export {};
