import type { Fassung, Paket, Sammlungsfassung, Werk } from './vertrag.ts';
export interface Kapitel { nummer: number; werk: Werk; fassung: Fassung; praefix: string }
export function kapitel(paket: Paket, sf: Sammlungsfassung): Kapitel[] {
  return sf.teile.map((t, i) => {
    const werk = paket.werke.find((w) => w.id === t.werk)!;
    const fassung = werk.fassungen.find((f) => f.id === t.fassung)!;
    return { nummer: i + 1, werk, fassung, praefix: `k${i + 1}-` };
  });
}
