// Simuliert die Prüfstelle (später F0 in Open Intelligence): Erfasst Dateiliste
// mit Größe und SHA-256 und bindet Sammlungsteile an die genaue Fassung.
// Nur für das erfundene Beispielpaket. Danach muss „npm run pruefen:paket“ bestehen.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, dirname, resolve } from 'node:path';
import { sha256, bindungsHash } from '../src/lib/hash.ts';
import type { Paket } from '../src/lib/vertrag.ts';

const pfad = resolve(process.argv[2] ?? 'daten/beispiel/paket.json');
const ordner = dirname(pfad);
const paket = JSON.parse(readFileSync(pfad, 'utf8')) as Paket;
if (paket.fiktiv !== true) throw new Error('Versiegelt werden nur fiktive Beispielpakete.');

function dateienIn(o: string): string[] {
  return readdirSync(o).flatMap((n) => {
    const p = join(o, n);
    return statSync(p).isDirectory() ? dateienIn(p) : [p];
  });
}
paket.dateien = ['quellen', 'abbildungen']
  .flatMap((u) => dateienIn(join(ordner, u)))
  .sort()
  .map((p) => {
    const b = readFileSync(p);
    return { pfad: relative(ordner, p).split('\\').join('/'), sha256: sha256(b), bytes: b.length };
  });
for (const s of paket.sammlungen) {
  for (const sf of s.fassungen) {
    for (const t of sf.teile) {
      const f = paket.werke.find((w) => w.id === t.werk)?.fassungen.find((x) => x.id === t.fassung);
      if (!f) throw new Error(`Teil ${t.fassung} nicht gefunden.`);
      t.sha256 = bindungsHash(paket, f);
    }
  }
}
writeFileSync(pfad, JSON.stringify(paket, null, 2) + '\n');
console.log(`Versiegelt: ${paket.dateien.length} Dateien, ${paket.sammlungen.length} Sammlung(en) → ${relative(process.cwd(), pfad)}`);
