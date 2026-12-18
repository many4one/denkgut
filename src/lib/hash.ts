import { createHash } from 'node:crypto';

export function sha256(daten: string | Uint8Array): string {
  return createHash('sha256').update(daten).digest('hex');
}

/** JSON mit sortierten Schlüsseln, damit Prüfsummen nicht von der Reihenfolge abhängen. */
export function kanonisch(wert: unknown): string {
  if (wert === null || typeof wert !== 'object') return JSON.stringify(wert);
  if (Array.isArray(wert)) return '[' + wert.map(kanonisch).join(',') + ']';
  const obj = wert as Record<string, unknown>;
  return (
    '{' +
    Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort()
      .map((k) => JSON.stringify(k) + ':' + kanonisch(obj[k]))
      .join(',') +
    '}'
  );
}

export function fassungsHash(fassung: unknown): string {
  return sha256(kanonisch(fassung));
}
