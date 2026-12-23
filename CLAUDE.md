# Portale domandedisoccupazione.it

Dal 25/11/2026 le guide e gli strumenti si stanno spostando su praticheflaiano.it (repo praticheflaiano/Varie): qui restano le pagine non ancora trasferite, i rimandi 308 in `vercel.json` e due funzioni usate da praticheflaiano.it, che qui hanno la chiave OpenRouter: `api/analyze-document` (lettura dei documenti del calcolo NASpI) e `api/trova-invalidita` (chat del calcolo della percentuale di invalidità, dal 29/11/2026; legge l'elenco da `https://praticheflaiano.it/data/invalidita-malattie.json` (richieste `v: 2`, dal 23/12/2026) o `invalidita-voci.json` (vecchie) e non registra il testo delle conversazioni). Da praticheflaiano.it si chiamano con i rimandi `/api/naspi/analyze-document` e `/api/invalidita/trova` del `vercel.json` di produzione (repo Varie, `vault/riferimenti/vercel-produzione/`).

## Prima di unire una modifica
La CI (`.github/workflows/ci.yml`) esegue quattro controlli. Vanno eseguiti tutti in locale prima del push, e la PR si unisce solo con la CI verde:

```
npm run typecheck
npm run lint
npm run test -- --run
npm run build
```

- Ogni pagina nuova va aggiunta alla lista delle pagine note in `src/lib/__tests__/related.test.ts`.
- Una pagina trasferita su praticheflaiano.it: rimando 308 in `vercel.json` e fuori dalla sitemap (`astro.config.mjs`).
