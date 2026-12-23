import { describe, it, expect, vi, beforeEach } from 'vitest';
import { validaEntrata, filtraRisposta, costruisciMessaggi, togliPercentuali, leggiJson, elencoValido, CORTESIA, MAX_VOCI, ISTRUZIONI, filtraRisposta2, costruisciMessaggi2, malattieValide, type VoceElenco, type Malattia } from '../invalidita';

const voce = (c: string, s = `nome ${c}`): VoceElenco => ({ c, t: `TESTO ${c}`, s, g: 0, gruppo: 'Apparato cardiocircolatorio', parole: ['infarto'] });
const ELENCO = Array.from({ length: 120 }, (_, i) => voce(String(6000 + i)));
const CODICI = new Set(ELENCO.map((v) => v.c));

describe('invalidita — validaEntrata', () => {
    it('accetta una conversazione corretta', () => {
        const r = validaEntrata({ messaggi: [{ ruolo: 'utente', testo: 'ho avuto un infarto' }] });
        expect(r.ok).toBe(true);
    });
    it('rifiuta entrata vuota o senza messaggi', () => {
        expect(validaEntrata({}).ok).toBe(false);
        expect(validaEntrata({ messaggi: [] }).ok).toBe(false);
        expect(validaEntrata(null).ok).toBe(false);
    });
    it('rifiuta un testo oltre 600 caratteri', () => {
        expect(validaEntrata({ messaggi: [{ ruolo: 'utente', testo: 'a'.repeat(601) }] }).ok).toBe(false);
    });
    it('rifiuta più di 6 messaggi della persona', () => {
        const messaggi = Array.from({ length: 7 }, () => ({ ruolo: 'utente', testo: 'ciao' }));
        expect(validaEntrata({ messaggi }).ok).toBe(false);
    });
    it("rifiuta se l'ultimo messaggio non è della persona", () => {
        expect(validaEntrata({ messaggi: [{ ruolo: 'utente', testo: 'ciao' }, { ruolo: 'ai', testo: 'ciao' }] }).ok).toBe(false);
    });
});

describe('invalidita — filtraRisposta', () => {
    it('toglie i codici che non esistono e i doppioni', () => {
        const r = filtraRisposta({ risposta: 'Ecco', domanda: '', voci: [{ codice: '6001', perche: 'a' }, { codice: '9999', perche: 'b' }, { codice: '6001', perche: 'c' }], fuori_tabella: false }, CODICI);
        expect(r.voci.map((v) => v.codice)).toEqual(['6001']);
    });
    it(`tiene al massimo ${MAX_VOCI} voci`, () => {
        const voci = ELENCO.slice(0, 12).map((v) => ({ codice: v.c, perche: '' }));
        expect(filtraRisposta({ risposta: 'x', domanda: '', voci, fuori_tabella: false }, CODICI).voci).toHaveLength(MAX_VOCI);
    });
    it('con una risposta non valida restituisce il testo di cortesia e fuori_tabella', () => {
        expect(filtraRisposta(null, CODICI)).toEqual({ risposta: CORTESIA, voci: [], fuori_tabella: true });
        expect(filtraRisposta(leggiJson('non è json'), CODICI)).toEqual({ risposta: CORTESIA, voci: [], fuori_tabella: true });
    });
    it('toglie le frasi con percentuali', () => {
        const r = filtraRisposta({ risposta: 'Ho trovato lo scompenso. Ti spetta il 75%.', domanda: '', voci: [{ codice: '6002', perche: 'vale il 46 per cento' }], fuori_tabella: false }, CODICI);
        expect(r.risposta).toBe('Ho trovato lo scompenso.');
        expect(r.voci[0].perche).toBe('');
    });
    it("ADHD senza danno cerebrale: toglie 2301-2303 e mette fuori_tabella", () => {
        const dentro = new Set([...CODICI, '2301', '2302', '2303']);
        const modello = { risposta: 'Ok', domanda: '', voci: [{ codice: '2301', perche: 'a' }, { codice: '2302', perche: 'b' }, { codice: '2303', perche: 'c' }, { codice: '6001', perche: 'd' }], fuori_tabella: false };
        const r = filtraRisposta(modello, dentro, 'Mio figlio di 9 anni ha l\'ADHD');
        expect(r.voci.map((v) => v.codice)).toEqual(['6001']);
        expect(r.fuori_tabella).toBe(true);
        const solo = filtraRisposta({ ...modello, voci: modello.voci.slice(0, 3) }, dentro, 'ha un deficit di attenzione e iperattività');
        expect(solo.voci).toEqual([]);
        expect(solo.fuori_tabella).toBe(true);
    });
    it('ADHD con danno cerebrale dichiarato: tiene 2301-2303', () => {
        const dentro = new Set([...CODICI, '2301', '2302', '2303']);
        const modello = { risposta: 'Ok', domanda: '', voci: [{ codice: '2301', perche: 'a' }], fuori_tabella: false };
        for (const t of ['ADHD dopo un trauma cranico', 'ADHD e lesione cerebrale', 'iperattività da danno cerebrale', 'ADHD con encefalopatia']) {
            const r = filtraRisposta(modello, dentro, t);
            expect(r.voci.map((v) => v.codice)).toEqual(['2301']);
            expect(r.fuori_tabella).toBe(false);
        }
    });
    it('senza ADHD le voci 2301-2303 restano', () => {
        const dentro = new Set([...CODICI, '2301']);
        const r = filtraRisposta({ risposta: 'Ok', domanda: '', voci: [{ codice: '2301', perche: 'a' }], fuori_tabella: false }, dentro, 'ho avuto un ictus');
        expect(r.voci.map((v) => v.codice)).toEqual(['2301']);
    });
    it('omette la domanda vuota', () => {
        expect(filtraRisposta({ risposta: 'ok', domanda: '  ', voci: [{ codice: '6003', perche: '' }], fuori_tabella: false }, CODICI)).not.toHaveProperty('domanda');
    });
});

describe('invalidita — messaggi e utilità', () => {
    it("mette l'elenco nel messaggio di sistema e il testo della persona tra i tag", () => {
        const m = costruisciMessaggi(ELENCO.slice(0, 2), [{ ruolo: 'utente', testo: 'infarto' }, { ruolo: 'ai', testo: 'Quale classe?' }, { ruolo: 'utente', testo: 'seconda' }]);
        expect(m[0].role).toBe('system');
        expect(m[0].content).toContain('6000 | nome 6000 | TESTO 6000');
        expect(m.slice(1).map((x) => x.role)).toEqual(['user', 'assistant', 'user']);
        expect(m[1].content).toBe('<messaggio>infarto</messaggio>');
    });
    it('le istruzioni indicano le voci generali dei tumori', () => {
        expect(ISTRUZIONI).toContain('9322, 9323 e 9325');
    });
    it("le istruzioni dicono che ADHD e simili non hanno una voce e vietano 2301-2303 senza danno cerebrale", () => {
        expect(ISTRUZIONI).toMatch(/\n11\. ADHD \(deficit di attenzione e iperattività\)/);
        expect(ISTRUZIONI).toContain('fibromialgia, endometriosi e long covid');
        expect(ISTRUZIONI).toContain('2301, 2302, 2303');
        expect(ISTRUZIONI).toContain('per i minori la commissione guarda');
    });
    it('togliPercentuali lascia le frasi senza numeri percentuali', () => {
        expect(togliPercentuali('Prima frase. Seconda 10%. Terza.')).toBe('Prima frase. Terza.');
    });
    it('leggiJson legge anche il JSON dentro un blocco di codice', () => {
        expect(leggiJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    });
    it('elencoValido vuole almeno 100 voci con i campi giusti', () => {
        expect(elencoValido({ voci: ELENCO })).toHaveLength(120);
        expect(elencoValido({ voci: ELENCO.slice(0, 10) })).toBeNull();
        expect(elencoValido({})).toBeNull();
    });
});

describe('trova-invalidita — handler', () => {
    beforeEach(() => {
        vi.resetModules();
        vi.restoreAllMocks();
    });

    const risposta = () => {
        const res = { statusCode: 0, body: undefined as unknown, headers: {} as Record<string, string> };
        return Object.assign(res, {
            status(c: number) { res.statusCode = c; return this; },
            json(b: unknown) { res.body = b; return this; },
            setHeader(k: string, v: string) { res.headers[k] = v; },
        });
    };

    it('non scrive nei log il testo della persona e restituisce solo codici validi', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ voci: ELENCO }) })));
        vi.doMock('../openrouter.js', () => ({
            callOpenRouter: vi.fn(async () => ({
                model: 'm',
                choices: [{ message: { content: JSON.stringify({ risposta: 'Ecco', domanda: '', voci: [{ codice: '6001', perche: 'infarto' }, { codice: 'XXXX', perche: '' }], fuori_tabella: false }) } }],
                usage: { total_tokens: 10, cost: 0.001 },
            })),
        }));
        const log = vi.spyOn(console, 'log').mockImplementation(() => {});
        const { default: handler } = await import('../../trova-invalidita');
        const res = risposta();
        const segreto = 'testo-privato-della-persona';
        await handler({ method: 'POST', headers: { origin: 'https://praticheflaiano.it', 'x-forwarded-for': '1.2.3.4' }, body: { messaggi: [{ ruolo: 'utente', testo: segreto }] } } as never, res as never);
        expect(res.statusCode).toBe(200);
        expect((res.body as { voci: { codice: string }[] }).voci.map((v) => v.codice)).toEqual(['6001']);
        expect(log.mock.calls.flat().join(' ')).not.toContain(segreto);
        vi.unstubAllGlobals();
    });

    it('rifiuta origini estranee e metodi diversi da POST', async () => {
        const { default: handler } = await import('../../trova-invalidita');
        const r1 = risposta();
        await handler({ method: 'GET', headers: {} } as never, r1 as never);
        expect(r1.statusCode).toBe(405);
        const r2 = risposta();
        await handler({ method: 'POST', headers: { origin: 'https://evil.example.com' }, body: {} } as never, r2 as never);
        expect(r2.statusCode).toBe(403);
    });
});

describe('invalidita — versione 2 (malattie del percorso)', () => {
    const LISTA: Malattia[] = Array.from({ length: 110 }, (_, i) => ({ id: `v:${i}`, nome: `malattia ${i}`, parole: ['parola'] }));
    LISTA.push({ id: 'c:protesi-gamba', nome: 'Protesi', parole: ['protesi'], livelli: [{ id: 'anca-dx', t: 'Anca destra' }, { id: 'ginocchio-dx', t: 'Ginocchio destro' }] });
    it('riconosce v: 2 e accetta ancora le richieste vecchie', () => {
        const messaggi = [{ ruolo: 'utente', testo: 'diabete' }];
        expect(validaEntrata({ v: 2, messaggi })).toMatchObject({ ok: true, v2: true });
        expect(validaEntrata({ messaggi })).toMatchObject({ ok: true, v2: false });
        expect(validaEntrata({ v: 3, messaggi }).ok).toBe(false);
    });
    it('toglie id e livelli inesistenti e percentuali, accetta id senza prefisso e unisce i doppioni', () => {
        const r = filtraRisposta2({ risposta: 'Ho capito. Hai il 60%.', fuori_tabella: false, malattie: [
            { id: 'c:protesi-gamba', certa: true, opzioni: ['anca-dx', 'boh', 'anca-dx'] },
            { id: 'protesi-gamba', certa: true, opzioni: ['ginocchio-dx'] },
            { id: 'inventata', certa: true, opzioni: [] },
            { id: 'v:3', certa: 'si', opzioni: ['x'] },
        ] }, LISTA);
        expect(r).toEqual({ risposta: 'Ho capito.', fuori_tabella: false, malattie: [{ id: 'c:protesi-gamba', certa: true, opzioni: ['anca-dx', 'ginocchio-dx'] }, { id: 'v:3', certa: false, opzioni: [] }] });
    });
    it('con una risposta non valida restituisce il testo di cortesia', () => {
        expect(filtraRisposta2(null, LISTA)).toEqual({ risposta: CORTESIA, malattie: [], fuori_tabella: false });
    });
    it('mette i livelli nell\'elenco e il testo della persona tra i tag', () => {
        const m = costruisciMessaggi2(LISTA, [{ ruolo: 'utente', testo: 'protesi' }]);
        expect(JSON.stringify(m[0].content)).toContain('anca-dx: Anca destra');
        expect(m[1].content).toBe('<messaggio>protesi</messaggio>');
    });
    it('rifiuta un elenco troppo corto o malformato', () => {
        expect(malattieValide({ malattie: LISTA })).not.toBeNull();
        expect(malattieValide({ malattie: LISTA.slice(0, 5) })).toBeNull();
        expect(malattieValide({})).toBeNull();
    });
});
