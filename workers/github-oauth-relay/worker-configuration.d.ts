import type { Env as OAuthRelayEnv } from './worker';

declare global {
  type Env = OAuthRelayEnv;
}

export {};
