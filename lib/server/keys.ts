/** A feature was used whose API key is not set. Routes answer it with "key_not_set", not a crash. */
export class KeyNotSetError extends Error {
  constructor(public key: string) {
    super(`${key} is not set`);
  }
}

/** The key's value, or a KeyNotSetError naming it. */
export function requireKey(name: string): string {
  const value = process.env[name];
  if (!value) throw new KeyNotSetError(name);
  return value;
}
