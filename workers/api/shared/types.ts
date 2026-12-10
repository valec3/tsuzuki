/**
 * Environment bindings and Context variables for the Tsuzuki Worker.
 */
export type Env = {
  Bindings: {
    tsuzuki_db: D1Database;
    tsuzuki_covers: R2Bucket;
    BETTER_AUTH_SECRET: string;
    BETTER_AUTH_URL?: string;
  };
  Variables: {
    db: D1Database;
    auth: import('./auth').AuthSession;
  };
};


