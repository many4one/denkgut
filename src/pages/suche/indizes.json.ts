import { ladeStand } from '../../lib/laden.ts';
import { fassungsPraefix, sammlungsPraefix } from '../../lib/adressen.ts';

// Nur Pfade: Jede Fassung hat ihren eigenen Suchindex im eigenen Adressbereich,
// damit eine Sperre auch die Suchdaten dieser Fassung erfasst.
export function GET() {
  const { plan } = ladeStand();
  const indizes = [
    '/pagefind/',
    ...plan.artikel.filter((a) => a.fassung.ausgaben.includes('suche')).map((a) => `${fassungsPraefix(a.werk, a.fassung)}_pagefind/`),
    ...plan.sammlungen.filter((s) => s.fassung.ausgaben.includes('suche')).map((s) => `${sammlungsPraefix(s.sammlung, s.fassung)}_pagefind/`),
  ];
  return new Response(JSON.stringify({ indizes }), { headers: { 'Content-Type': 'application/json' } });
}
