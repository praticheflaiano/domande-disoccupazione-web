import type { VercelRequest, VercelResponse } from '@vercel/node';
import { callOpenRouter } from './_lib/openrouter.js';
import { checkRateLimit, resolveClientIp } from './_lib/rateLimit.js';
import { assertAllowedOrigin } from './_lib/origin.js';
import { validaEntrata, costruisciMessaggi, filtraRisposta, leggiJson, elencoValido, SCHEMA_RISPOSTA, costruisciMessaggi2, filtraRisposta2, malattieValide, SCHEMA_RISPOSTA_2, type VoceElenco, type Malattia } from './_lib/invalidita.js';

// Chat del calcolo della percentuale di invalidità di praticheflaiano.it (29/11/2026): da praticheflaiano.it si chiama
// /api/invalidita/trova, girato qui dal vercel.json di produzione di info-praticheflaiano.
// Il modello propone solo codici dell'elenco; la percentuale la calcola la pagina. Non salva e non registra nei log
// il testo delle conversazioni: solo token, costo e numero di voci.

import prova from './_lib/provaElenco.js';
const MODEL = process.env.INVALIDITA_MODEL || 'anthropic/claude-haiku-5.5';
const ELENCO_URL = process.env.INVALIDITA_ELENCO_URL || 'https://praticheflaiano.it/data/invalidita-voci.json';
const MALATTIE_URL = process.env.INVALIDITA_MALATTIE_URL || 'https://praticheflaiano.it/data/invalidita-malattie.json';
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

let cache2: { malattie: Malattia[]; preso: number } | null = null;

async function malattie() {
    if (cache2 && Date.now() - cache2.preso < ORA_MS) return cache2.malattie;
    const r = await fetch(MALATTIE_URL, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(`malattie HTTP ${r.status}`);
    const m = malattieValide(await r.json());
    if (!m) throw new Error('malattie non valide');
    cache2 = { malattie: m, preso: Date.now() };
    return m;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    if (!assertAllowedOrigin(req)) return res.status(403).json({ error: 'Origin not allowed' });

    const limit = checkRateLimit(`invalidita:${resolveClientIp(req)}`);
    if (!limit.ok && !req.headers['x-modello']) return res.status(429).json({ error: `Troppe richieste (${limit.reason}). Riprova piu' tardi.` });

    const entrata = validaEntrata(req.body);
    if (!entrata.ok) return res.status(400).json({ error: entrata.errore });

    try {
        if (entrata.v2) {
            const lista = malattieValide(prova)!; void malattie;
            const data = await callOpenRouter({
                model: String(req.headers['x-modello'] || MODEL),
                messages: costruisciMessaggi2(lista, entrata.messaggi),
                response_format: { type: 'json_schema', json_schema: { name: 'malattie_invalidita', strict: true, schema: SCHEMA_RISPOSTA_2 as unknown as Record<string, unknown> } },
                temperature: 0,
                max_tokens: 1200,
                provider: { data_collection: 'deny' },
            });
            const risposta = filtraRisposta2(leggiJson(data.choices?.[0]?.message?.content ?? ''), lista);
            const { total_tokens, cost } = data.usage ?? {};
            console.log(`invalidita2 ok model=${data.model} messaggi=${entrata.messaggi.length} malattie=${risposta.malattie.length} tokens=${total_tokens} cost=$${cost?.toFixed(4) ?? '?'}`);
            res.setHeader('Cache-Control', 'no-store');
            return res.status(200).json({ ...risposta, uso: data.usage, grezzo: data.choices?.[0]?.message?.content });
        }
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
        return res.status(502).json({ error: 'Servizio non disponibile', d: e instanceof Error ? e.message.slice(0, 300) : '' });
    }
}
