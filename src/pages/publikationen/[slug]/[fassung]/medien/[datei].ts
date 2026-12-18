import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ladeStand } from '../../../../../lib/laden.ts';

// Jede Fassung erhält eigene Kopien ihrer Medien im eigenen Adressbereich.
export function getStaticPaths() {
  const { plan } = ladeStand();
  return plan.artikel.flatMap(({ werk, fassung }) =>
    fassung.elemente.filter((e) => e.rechte.html === 'erlaubt').map((e) => ({
      params: { slug: werk.slug, fassung: `f${fassung.nummer}`, datei: e.datei.split('/').pop()! },
      props: { datei: e.datei },
    })),
  );
}
export function GET({ props }: { props: { datei: string } }) {
  const { ordner } = ladeStand();
  return new Response(readFileSync(join(ordner, props.datei)), { headers: { 'Content-Type': 'image/svg+xml' } });
}
