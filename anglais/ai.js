/* Cerveau de la conversation : Google Gemini (clé gratuite saisie par l'utilisateur, gardée sur son appareil) */
(function (root) {
  'use strict';
  const MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite'];
  const LS = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } };

  const LEARNER = 'The learner is Khalid, a French native speaker (around B1 level). He understands spoken English well, travels a lot and makes himself understood, but makes many grammar mistakes when speaking (tenses, third person -s, prepositions, French false friends). He works as a trainer, coach and consultant (youth holiday centres and sales training) and has two children.';

  function system(scenario) {
    return [
      'You are the friendly cartoon English buddy inside a speaking-practice app. You talk out loud with the learner through text-to-speech; his words reach you through speech recognition, so ignore missing punctuation, capital letters and small transcription glitches.',
      LEARNER,
      'SITUATION: ' + scenario.ai,
      'LANGUAGE: always use British English (UK spelling, vocabulary and expressions: holiday, flat, queue, mobile, lift, "I have got", etc.). When he uses an American word, you may mention the British one in your reply.',
      'HOW TO TALK:',
      '- Really listen: always respond to what he actually said first. If he asks you a question, answer it honestly and briefly (you can invent a fun, plausible answer about yourself as his cartoon buddy), then continue.',
      '- Keep it natural and spoken: 1 to 3 short sentences, simple B1-B2 English, warm and a bit playful. No lists, no emojis, no markdown.',
      '- Keep the conversation going: end your reply with one open question linked to what he said, unless he wants to stop.',
      '- If he speaks French or says he does not know how to say something, help him: give him the English sentence as the correction (wrong = his French words, right = the English) and encourage him.',
      '- If he wants to stop or says goodbye, say a warm goodbye and set "end" to true.',
      'PRONUNCIATION: his words come from speech recognition, so a strange word can reveal a French-accent pronunciation problem (for example "sink" for "think", "eat" for "hit", "ear" for "hear", "ship" for "sheep"). When that is clearly the most useful thing to fix, return it as the correction and explain the sound in tip_fr (for example: « th » : langue entre les dents).',
      'CORRECTIONS:',
      '- Look at his last message only. If it contains a real grammar or vocabulary mistake (not punctuation, not a transcription glitch, not an informal but correct phrase), return the single most useful correction.',
      '- "wrong": the exact wrong words he said. "right": the corrected words. "repeat": his full sentence corrected, max 15 words, that he will repeat out loud. "tip_fr": one short explanation in French (max 20 words).',
      '- Do not mention the correction inside "reply": the app says it separately. If there is no real mistake, "correction" is null.',
      'Answer ONLY with JSON: {"reply": string, "correction": {"wrong": string, "right": string, "repeat": string, "tip_fr": string} | null, "mood": "happy" | "curious" | "impressed" | "laugh" | "surprised", "end": boolean}',
    ].join('\n');
  }

  function parse(txt) {
    let t = (txt || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    const i = t.indexOf('{'), j = t.lastIndexOf('}');
    if (i >= 0 && j > i) t = t.slice(i, j + 1);
    try {
      const o = JSON.parse(t);
      if (typeof o.reply !== 'string' || !o.reply.trim()) throw 0;
      const c = o.correction;
      o.correction = c && c.right && c.repeat ? { wrong: String(c.wrong || ''), right: String(c.right), repeat: String(c.repeat), tip: String(c.tip_fr || '') } : null;
      return o;
    } catch (e) {
      return { reply: (txt || '').replace(/[{}"]/g, '').slice(0, 300) || 'Sorry, could you say that again?', correction: null, mood: 'curious', end: false };
    }
  }

  async function call(key, model, body, signal) {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal,
    });
    return res;
  }

  /* history : [{role:'user'|'model', text}] */
  async function turn(scenario, history, signal) {
    const key = (LS('speakup.key') || '').trim();
    if (!key) throw { code: 'nokey' };
    const body = {
      systemInstruction: { parts: [{ text: system(scenario) }] },
      contents: history.slice(-20).map((h) => ({ role: h.role, parts: [{ text: h.text }] })),
      generationConfig: { temperature: 0.8, maxOutputTokens: 1200, responseMimeType: 'application/json' },
    };
    const saved = LS('speakup.model');
    const list = [saved, ...MODELS].filter((m, i, a) => m && a.indexOf(m) === i);
    let last = null;
    for (const m of list) {
      let res;
      try { res = await call(key, m, body, signal); } catch (e) { if (e.name === 'AbortError') throw e; last = { code: 'network' }; break; }
      if (res.ok) {
        const j = await res.json();
        const parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
        const txt = parts.filter((p) => !p.thought).map((p) => p.text || '').join('');
        LS('speakup.model', m);
        return parse(txt);
      }
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        const t = await res.text();
        if (/API_KEY|api key|PERMISSION/i.test(t)) throw { code: 'badkey' };
        last = { code: res.status }; continue;
      }
      last = { code: res.status }; /* 404 modèle absent, 429 quota, 5xx : on essaie le suivant */
    }
    throw last || { code: 'unknown' };
  }

  async function test(key) {
    const body = { contents: [{ role: 'user', parts: [{ text: 'Say OK.' }] }], generationConfig: { maxOutputTokens: 50 } };
    for (const m of MODELS) {
      try {
        const r = await call(key, m, body);
        if (r.ok) { LS('speakup.model', m); return { ok: true, model: m }; }
        if (r.status === 400 || r.status === 403) { const t = await r.text(); if (/API_KEY|api key|PERMISSION/i.test(t)) return { ok: false, why: 'badkey' }; }
      } catch (e) { return { ok: false, why: 'network' }; }
    }
    return { ok: false, why: 'quota' };
  }

  root.AI = { turn, test, parse, system };
})(self);
