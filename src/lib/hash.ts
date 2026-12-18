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

/**
 * Bindungshash einer Artikelfassung für Sammlungen: die Fassung selbst, dazu die
 * aufgelösten Belege (Quelle mit Angaben, Fundstelle) und die Prüfsummen der
 * Elementdateien. Ändert sich eine Fundstelle oder Datei, fällt die Bindung auf.
 */
export function bindungsHash(
  paket: { quellen: { id: string; fundstellen: { id: string }[] }[]; dateien: { pfad: string; sha256: string }[] },
  fassung: { belege: { fundstelle: { quelle: string; stelle: string } }[]; elemente: { datei: string }[] },
): string {
  const belege = fassung.belege.map((b) => {
    const q = paket.quellen.find((x) => x.id === b.fundstelle?.quelle);
    const { fundstellen: _alle, ...angaben } = q ?? { fundstellen: [] };
    return { quelle: q ? angaben : null, stelle: q?.fundstellen.find((x) => x.id === b.fundstelle?.stelle) ?? null };
  });
  const dateien = fassung.elemente.map((e) => paket.dateien.find((d) => d.pfad === e.datei)?.sha256 ?? null);
  return sha256(kanonisch({ fassung, belege, dateien }));
}
