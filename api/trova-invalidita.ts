import type { VercelRequest, VercelResponse } from '@vercel/node';
import { callOpenRouter } from './_lib/openrouter.js';
import { checkRateLimit, resolveClientIp } from './_lib/rateLimit.js';
import { assertAllowedOrigin } from './_lib/origin.js';
import { validaEntrata, costruisciMessaggi, filtraRisposta, leggiJson, elencoValido, SCHEMA_RISPOSTA, type VoceElenco } from './_lib/invalidita.js';

// Chat del calcolo della percentuale di invalidità di praticheflaiano.it (29/11/2026): da praticheflaiano.it si chiama
// /api/invalidita/trova, girato qui dal vercel.json di produzione di info-praticheflaiano.
// Il modello propone solo codici dell'elenco; la percentuale la calcola la pagina. Non salva e non registra nei log
// il testo delle conversazioni: solo token, costo e numero di voci.

const MODEL = process.env.INVALIDITA_MODEL || 'anthropic/claude-haiku-5.5';
const ELENCO_URL = process.env.INVALIDITA_ELENCO_URL || 'https://praticheflaiano.it/data/invalidita-voci.json';
const ORA_MS = 60 * 60 * 1000;

let cache: { voci: VoceElenco[]; codici: Set<string>; preso: number } | null = null;

async function elenco() {
    if (cache && Date.now() - cache.preso < ORA_MS) return cache;
    const r = await fetch(ELENCO_URL, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(`elenco HTTP ${r.status}`);
    const voci = elencoValido(await r.json());
    if (!voci) throw new Error('elenco non valido');
    cache = { voci, codici: new Set(voci.map((v) => v.c)), preso: Date.now() };
    return cache;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    if (!assertAllowedOrigin(req)) return res.status(403).json({ error: 'Origin not allowed' });

    const limit = checkRateLimit(`invalidita:${resolveClientIp(req)}`);
    if (!limit.ok) return res.status(429).json({ error: `Troppe richieste (${limit.reason}). Riprova piu' tardi.` });

    const entrata = validaEntrata(req.body);
    if (!entrata.ok) return res.status(400).json({ error: entrata.errore });

    try {
        const { voci, codici } = await elenco();
        const data = await callOpenRouter({
            model: MODEL,
            messages: costruisciMessaggi(voci, entrata.messaggi),
            response_format: { type: 'json_schema', json_schema: { name: 'voci_invalidita', strict: true, schema: SCHEMA_RISPOSTA as unknown as Record<string, unknown> } },
            temperature: 0,
            max_tokens: 1200,
            provider: { data_collection: 'deny' },
        });
        const risposta = filtraRisposta(leggiJson(data.choices?.[0]?.message?.content ?? ''), codici, entrata.messaggi.filter((m) => m.ruolo === 'utente').map((m) => m.testo).join(' '));
        const { total_tokens, cost } = data.usage ?? {};
        console.log(`invalidita ok model=${data.model} messaggi=${entrata.messaggi.length} voci=${risposta.voci.length} tokens=${total_tokens} cost=$${cost?.toFixed(4) ?? '?'}`);
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).json(risposta);
    } catch (e) {
        console.error(`invalidita errore: ${e instanceof Error ? e.message.slice(0, 200) : 'sconosciuto'}`);
        return res.status(502).json({ error: 'Servizio non disponibile' });
    }
}
