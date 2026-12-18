import { ladeStand } from '../lib/laden.ts';
import { fassungsPraefix, sammlungsPraefix } from '../lib/adressen.ts';
import { esc, TESTHINWEIS } from '../lib/darstellung.ts';

// Feed mit Titel, Link und redaktioneller Kurzfassung. Kein Volltext, keine Elemente.
export function GET({ site }: { site: URL }) {
  const { plan } = ladeStand();
  const eintraege = [
    ...plan.artikel.filter((a) => a.fassung.ausgaben.includes('feed')).map((a) => ({ titel: `${a.fassung.titel} (Fassung ${a.fassung.nummer})`, pfad: fassungsPraefix(a.werk, a.fassung), datum: a.fassung.datum, text: a.fassung.kurzfassung, id: a.fassung.id })),
    ...plan.sammlungen.filter((s) => s.fassung.ausgaben.includes('feed')).map((s) => ({ titel: `${s.fassung.titel} (Fassung ${s.fassung.nummer})`, pfad: sammlungsPraefix(s.sammlung, s.fassung), datum: s.fassung.datum, text: s.fassung.kurzfassung, id: s.fassung.id })),
  ].sort((a, b) => b.datum.localeCompare(a.datum));
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
<channel>
<title>Denkgut (fiktiver Test): Neue Veröffentlichungen</title>
<link>${new URL('/', site).href}</link>
<description>${esc(TESTHINWEIS)}</description>
<language>de</language>
${eintraege.map((e) => `<item>
<title>${esc(e.titel)}</title>
<link>${new URL(e.pfad, site).href}</link>
<guid isPermaLink="true">${new URL(e.pfad, site).href}</guid>
<pubDate>${new Date(e.datum + 'T09:00:00Z').toUTCString()}</pubDate>
<description>${esc(e.text + ' ' + TESTHINWEIS)}</description>
</item>`).join('\n')}
</channel>
</rss>
`;
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
}
