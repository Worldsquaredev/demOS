export type KeyStatus = {
  hasKeys: boolean;
  keyRevoked: boolean;
  keyRevokedAt: string | null;
} | null;
