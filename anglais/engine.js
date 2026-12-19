/* Moteur de correction + conversation, 100 % local et gratuit */
(function (root) {
  'use strict';

  /* ---------- Corrections (fautes classiques d'un francophone) ---------- */
  const RULES = [
    { id: 'am-agree', re: /\b(i'?m|i am) agree\b/i, fix: "I agree", tip: "En anglais on dit « I agree », sans « am ». « Agree » est déjà un verbe." },
    { id: 'years-old', re: /\bi (have|am having) (\d{1,2}) years?\b(?! old)/i, fix: (m) => `I am ${m[2]} years old`, tip: "L'âge se dit avec « to be » : « I am 38 years old », pas « I have »." },
    { id: 'since-duration', re: /\b(since) (\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|several|many|few) (years?|months?|weeks?|days?|hours?|minutes?)\b/i, fix: (m) => `for ${m[2]} ${m[3]}`, tip: "Pour une durée on dit « for » (for two years). « Since » s'utilise avec une date (since 2019)." },
    { id: 'third-person-have', re: /\b(he|she|it|my \w+|the \w+) have\b/i, fix: (m) => `${m[1]} has`, tip: "À la 3e personne du singulier : « has », pas « have »." },
    { id: 'third-person-dont', re: /\b(he|she|it) don'?t\b/i, fix: (m) => `${m[1]} doesn't`, tip: "À la 3e personne : « doesn't », pas « don't »." },
    { id: 'third-person-s', re: /\b(he|she) (go|work|live|like|want|need|play|speak|say|make|take|come|love|know|think|study|do)\b(?!\w)/i, fix: (m) => `${m[1]} ${addS(m[2])}`, tip: "Au présent, on ajoute un « s » au verbe avec he/she/it." },
    { id: 'people-is', re: /\bpeople (is|was)\b/i, fix: (m) => `people ${m[1] === 'is' ? 'are' : 'were'}`, tip: "« People » est un pluriel : « people are »." },
    { id: 'informations', re: /\b(informations|advices|furnitures|luggages|baggages|knowledges|equipments|trainings)\b/i, fix: (m) => m[1].replace(/s$/i, ''), tip: "Ce mot est indénombrable en anglais : pas de « s »." },
    { id: 'can-to', re: /\b(can|must|should|could|would|will) to (\w+)\b/i, fix: (m) => `${m[1]} ${m[2]}`, tip: "Après un modal (can, must, should…), pas de « to »." },
    { id: 'explain-me', re: /\b(explain|say|describe) me\b/i, fix: (m) => `${m[1]} to me`, tip: "Avec « explain » et « say », on dit « to me »." },
    { id: 'discuss-about', re: /\bdiscuss about\b/i, fix: "discuss", tip: "« Discuss » se construit sans « about »." },
    { id: 'depends-of', re: /\bdepends? of\b/i, fix: "depends on", tip: "On dit « depends on »." },
    { id: 'more-better', re: /\b(more better|more easier|more cheaper|more bigger|more faster)\b/i, fix: (m) => m[1].replace(/^more /i, ''), tip: "Pas de « more » devant un comparatif en -er (better, easier…)." },
    { id: 'want-that', re: /\bi want that (you|he|she|they|we) (\w+)\b/i, fix: (m) => `I want ${m[1] === 'you' ? 'you' : m[1] === 'he' ? 'him' : m[1] === 'she' ? 'her' : m[1] === 'they' ? 'them' : 'us'} to ${m[2]}`, tip: "On dit « I want you to do something », pas « want that »." },
    { id: 'make-trip', re: /\b(make|made|making) (a|the|my) (trip|travel|journey)\b/i, fix: (m) => `${m[1].replace('make', 'take').replace('made', 'took')} ${m[2]} ${m[3]}`, tip: "On « takes » a trip, on ne « makes » pas un voyage." },
    { id: 'travel-noun', re: /\b(a|the|my|our) travels?\b/i, fix: (m) => `${m[1]} trip`, tip: "« Travel » est indénombrable. Pour un voyage précis, dis « a trip »." },
    { id: 'look-forward-inf', re: /\blook(ing)? forward to (see|meet|visit|speak|talk|go)\b/i, fix: (m) => `look${m[1] || ''} forward to ${m[2]}ing`, tip: "Après « look forward to », le verbe prend -ing." },
    { id: 'past-time', re: /(?<=\b(?:yesterday|last (?:night|week|month|year|summer|weekend)|\d+ (?:days?|weeks?|months?|years?) ago)\b[^.?!]*?)\bi (go|come|see|eat|have|take|make|do|buy|meet|visit|start|finish|play|work|travel|stay|sleep|drive|get|speak|talk|watch|arrive|leave)\b/i, fix: (m) => `I ${PAST[m[1].toLowerCase()] || m[1]}`, tip: "Avec « yesterday », « last week », « ago »… le verbe se met au passé." },
    { id: 'past-time-front', re: /\bi (go|come|see|eat|take|make|buy|meet|visit|start|finish|play|travel|stay|sleep|drive|get|speak|talk|watch|arrive|leave)\b(?=[^.?!]*?\b(?:yesterday|last (?:night|week|month|year|summer|weekend)|\d+ (?:days?|weeks?|months?|years?) ago)\b)/i, fix: (m) => `I ${PAST[m[1].toLowerCase()] || m[1]}`, tip: "Avec « yesterday », « last week », « ago »… le verbe se met au passé." },
    { id: 'present-for', re: /\bi (work|live|study|teach|train|know|do)\b(?=[^.?!]*?\bfor (?:\d+|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|many|several|a few) (?:years?|months?|weeks?)\b)/i, fix: (m) => `I have ${PP[m[1].toLowerCase()] || m[1]}`, tip: "Une action qui continue jusqu'à maintenant, avec « for + durée », se met au present perfect : « I have worked… for 20 years »." },
    { id: 'am-for', re: /\bi am (?=(?:here|there|in \w+|married|a \w+|an \w+)\b[^.?!]*?\bfor (?:\d+|two|three|four|five|six|ten|twenty|many|several) (?:years?|months?|weeks?)\b)/i, fix: "I have been ", tip: "Avec « for + durée » : « I have been… for five years »." },
    { id: 'did-past', re: /\bdid (\w+ )?(went|came|saw|ate|took|made|bought|met|got|had|said)\b/i, fix: (m) => `did ${m[1] || ''}${BASE[m[2].toLowerCase()] || m[2]}`.replace('  ', ' '), tip: "Après « did », le verbe reste à l'infinitif (did you go)." },
    { id: 'married-with', re: /\b(married|marry) with\b/i, fix: "married to", tip: "On dit « married to » quelqu'un." },
    { id: 'actually-now', re: /\bactually (i|we) (am|are|work|live|have|do)\b/i, fix: (m) => `currently ${m[1]} ${m[2]}`, tip: "« Actually » veut dire « en fait ». Pour « actuellement », dis « currently »." },
    { id: 'assist-to', re: /\bassist(ed)? to\b/i, fix: (m) => (m[1] ? 'attended' : 'attend'), tip: "Faux ami : « assist » = aider. Pour « assister à », dis « attend »." },
    { id: 'i-am-here-since', re: /\bi (am|live|work|have been) here since (\d+ \w+)\b/i, fix: (m) => `I ${m[1]} here for ${m[2]}`, tip: "Une durée prend « for »." },
    { id: 'there-is-many', re: /\bthere (is|was) (many|a lot of \w+s|several|two|three|four|five|some \w+s)\b/i, fix: (m) => `there ${m[1] === 'is' ? 'are' : 'were'} ${m[2]}`, tip: "Devant un pluriel : « there are »." },
    { id: 'how-say', re: /\bhow (do )?(you|i) (call|say) (this|that|it)\b/i, fix: (m) => `what is this called`, tip: "Pour demander le nom : « What is this called? »" },
    { id: 'in-the-morning-fr', re: /\bi am agree\b/i, fix: "I agree", tip: "« I agree »." },
    { id: 'very-much-people', re: /\bvery much (people|friends|things|years)\b/i, fix: (m) => `a lot of ${m[1]}`, tip: "Devant un nom, on dit « a lot of » ou « many »." },
    { id: 'doesnt-s', re: /\b(he|she|it) doesn'?t (\w+s)\b/i, fix: (m) => `${m[1]} doesn't ${m[2].replace(/s$/, '')}`, tip: "Après « doesn't », le verbe reste sans « s »." },
    { id: 'i-am-go', re: /\bi am (go|work|live|eat|speak|play|travel|study)\b(?!ing)/i, fix: (m) => `I am ${m[1]}ing`.replace('eing', 'ing'), tip: "Avec « I am », le verbe prend -ing (I am going), ou dis simplement « I go »." },
    { id: 'my-name-is-call', re: /\bi (am|'m) call(ed)? /i, fix: "my name is ", tip: "Pour te présenter : « My name is… » ou « I'm called… »." },
    { id: 'learn-me', re: /\b(learn|teach) me (to|how)\b/i, fix: "teach me how", tip: "On dit « teach me » (pas « learn me »)." },
    { id: 'for-doing', re: /\bfor (to) (\w+)\b/i, fix: (m) => `to ${m[2]}`, tip: "Pour exprimer le but : « to + verbe » (I came to learn), sans « for »." },
  ];

  function addS(v) { v = v.toLowerCase(); if (v === 'go' || v === 'do') return v + 'es'; if (/(s|sh|ch|x)$/.test(v)) return v + 'es'; if (/[^aeiou]y$/.test(v)) return v.slice(0, -1) + 'ies'; return v + 's'; }
  const PAST = { go: 'went', come: 'came', see: 'saw', eat: 'ate', have: 'had', take: 'took', make: 'made', do: 'did', buy: 'bought', meet: 'met', visit: 'visited', start: 'started', finish: 'finished', play: 'played', work: 'worked', travel: 'travelled', stay: 'stayed', sleep: 'slept', drive: 'drove', get: 'got', speak: 'spoke', talk: 'talked', watch: 'watched', arrive: 'arrived', leave: 'left' };
  const PP = { work: 'worked', live: 'lived', study: 'studied', teach: 'taught', train: 'trained', know: 'known', do: 'done' };
  const BASE = { went: 'go', came: 'come', saw: 'see', ate: 'eat', took: 'take', made: 'make', bought: 'buy', met: 'meet', got: 'get', had: 'have', said: 'say' };

  function check(text) {
    const found = [];
    const seen = new Set();
    for (const r of RULES) {
      const m = text.match(r.re);
      if (!m || seen.has(r.fix)) continue;
      const fixed = typeof r.fix === 'function' ? r.fix(m) : r.fix;
      seen.add(r.fix);
      const wrong = m[0];
      if (wrong.toLowerCase().trim() === fixed.toLowerCase().trim()) continue;
      found.push({ id: r.id, wrong: wrong.trim(), right: fixed.trim(), tip: r.tip });
    }
    // dédoublonner les règles qui touchent le même fragment
    const out = [];
    for (const f of found) {
      if (!out.some((o) => o.wrong.toLowerCase().includes(f.wrong.toLowerCase()) || f.wrong.toLowerCase().includes(o.wrong.toLowerCase()))) out.push(f);
    }
    return out;
  }

  /* Applique les corrections (en repassant jusqu'à 2 fois pour les fautes qui en cachent une autre) */
  function applyFixes(text, issues) {
    let out = text;
    for (const i of issues) {
      const idx = out.toLowerCase().indexOf(i.wrong.toLowerCase());
      if (idx >= 0) out = out.slice(0, idx) + i.right + out.slice(idx + i.wrong.length);
    }
    return out;
  }
  function corrected(text, issues) {
    let out = applyFixes(text, issues);
    for (let pass = 0; pass < 2; pass++) {
      const more = check(out);
      if (!more.length) break;
      out = applyFixes(out, more);
    }
    return out.trim().replace(/^./, (c) => c.toUpperCase());
  }

  /* Le morceau de phrase à faire répéter : la proposition qui contient la première faute */
  function clauseFix(text, issues) {
    if (!issues.length) return text;
    const first = issues[0];
    const parts = text.split(/(\s*(?:\band\b|\bbut\b|\bso\b|\bbecause\b|[,.;!?])\s*)/i);
    let clause = null;
    for (let k = 0; k < parts.length; k += 2) {
      if (parts[k].toLowerCase().includes(first.wrong.toLowerCase())) { clause = parts[k]; break; }
    }
    if (!clause || clause.trim().split(/\s+/).length < 3) return corrected(text, issues);
    return corrected(clause.trim(), check(clause));
  }

  /* Compare la répétition de l'utilisateur à la phrase attendue (mots communs) */
  function similarity(a, b) {
    const w = (s) => s.toLowerCase().replace(/[^a-z' ]/g, '').split(/\s+/).filter(Boolean);
    const A = w(a), B = w(b);
    if (!B.length) return 0;
    const set = new Set(A);
    return B.filter((x) => set.has(x)).length / B.length;
  }

  /* ---------- Scénarios ---------- */
  const R = (re, say) => ({ re, say });
  const SCENARIOS = {
    chat: {
      title: 'Discuter librement',
      blurb: 'Questions du quotidien, une à la suite de l\'autre.',
      steps: [
        { q: "Hi Khalid! How is your day going so far?", react: [R(/\b(good|great|fine|well|nice|happy)\b/, "Glad to hear that!"), R(/\b(tired|busy|hard|difficult|stress|stressed|long)\b/, "Sounds like a demanding day. I hope it gets easier.")] },
        { q: "What did you do this morning?", react: [R(/\b(work|office|meeting|train|training)\b/, "That sounds productive."), R(/\b(kids|children|school|breakfast)\b/, "Mornings with children are always lively!")] },
        { q: "Tell me about something you are looking forward to this week.", react: [R(/\b(trip|travel|holiday|weekend|family)\b/, "That sounds like something to enjoy.")] },
        { q: "What is your favourite way to relax after a long day?", react: [R(/\b(sport|football|gym|run|walk)\b/, "Staying active is a great idea."), R(/\b(movie|film|series|video|tv)\b/, "A good film can really help you switch off.")] },
        { q: "If you could visit any country next year, where would you go, and why?", react: [R(/\b(scotland|england|uk|london|canterbury)\b/, "The United Kingdom is lovely. You know it a bit already, I think."), R(/\b(spain|italy|turkey|istanbul|greece|bulgaria)\b/, "What a beautiful choice!")] },
        { q: "Can you describe your job to me, as if I knew nothing about it?", react: [R(/\b(train|trainer|training|coach|consult)\b/, "So you help people learn and grow. That is a valuable job.")] },
        { q: "What is the hardest part of learning English for you?", react: [R(/\b(grammar|tense|tenses|verb|verbs)\b/, "Grammar is where most people struggle. That is exactly what we are working on."), R(/\b(speak|speaking|talk|confidence|shy)\b/, "Confidence grows with practice, and you are practising right now.")] },
      ],
    },
    travel: {
      title: 'Voyager',
      blurb: 'Aéroport, hôtel, restaurant, demander son chemin.',
      steps: [
        { q: "Good morning, sir. Welcome to the airport. Where are you flying today?", react: [R(/\b(london|edinburgh|glasgow|scotland)\b/, "Lovely, the weather there can be surprising!")] },
        { q: "Do you have any luggage to check in?", react: [R(/\b(no|none|only|hand)\b/, "Perfect, you can go straight to security."), R(/\b(yes|one|two|suitcase|bag)\b/, "Please put it on the scale for me.")] },
        { q: "Would you prefer a window seat or an aisle seat?", react: [R(/\bwindow\b/, "A window seat, great choice."), R(/\baisle\b/, "An aisle seat, so you can stretch your legs.")] },
        { q: "Your flight is delayed by one hour. Is that a problem for you?", react: [R(/\b(no|fine|ok|okay|problem)\b/, "Thank you for being so understanding.")] },
        { q: "You have arrived at the hotel. Good evening, how can I help you?", react: [R(/\b(reservation|booked|booking|book)\b/, "Of course, could I have your name, please?")] },
        { q: "Could I have your name and how many nights you are staying?", react: [R(/\b(night|nights|week|days)\b/, "Perfect, I have it here.")] },
        { q: "Breakfast is from seven to ten. Is there anything else you need?", react: [R(/\b(wifi|wi-fi|internet|password)\b/, "The password is on your key card."), R(/\b(no|nothing|thanks|thank)\b/, "Then enjoy your stay!")] },
        { q: "Now you are at a restaurant. Hello! Are you ready to order?", react: [R(/\b(chicken|fish|beef|burger|salad|pizza|pasta|steak|vegetarian|halal)\b/, "An excellent choice.")] },
        { q: "Would you like something to drink with that?", react: [R(/\b(water|tea|coffee|juice|coke|lemonade)\b/, "Coming right up.")] },
        { q: "You are lost in the city. A stranger asks: can I help you? What do you say?", react: [R(/\b(station|museum|castle|hotel|street|square|market|centre|center)\b/, "It is just ten minutes from here. Go straight, then turn left at the traffic lights.")] },
      ],
    },
    work: {
      title: 'Présenter mon métier',
      blurb: 'Se présenter, parler de ton parcours et de ton activité.',
      steps: [
        { q: "Hello, nice to meet you. Could you introduce yourself, please?", react: [R(/\b(khalid)\b/, "Nice to meet you, Khalid.")] },
        { q: "What do you do for a living?", react: [R(/\b(train|trainer|coach|consult)\w*\b/, "That is interesting, I would like to know more.")] },
        { q: "How long have you been working in this field?", react: [R(/\b(twenty|20|many|long)\b/, "That is a lot of experience."), R(/\b(ten|10|five|5|years)\b/, "That is solid experience.")] },
        { q: "What kind of people do you work with?", react: [R(/\b(young|youth|children|kids|teenagers|animators|directors|companies|clients)\b/, "That must be rewarding.")] },
        { q: "What is the biggest achievement of your career so far?", react: [R(/\b(contract|contracts|company|sales|group|team|camp|camps|stay|trip)\b/, "Congratulations, that is impressive.")] },
        { q: "What challenges do you face in your work?", react: [R(/\b(time|money|budget|people|paper|rules|safety)\b/, "Yes, I can imagine that is not easy.")] },
        { q: "Where do you see yourself in five years?", react: [R(/\b(director|camp|abroad|company|business|grow|book)\b/, "That is a clear plan. I wish you good luck.")] },
        { q: "Why should people choose to work with you? Convince me in a few sentences.", react: [R(/\b(experience|passion|serious|reliable|results)\b/, "That is a convincing answer.")] },
      ],
    },
    stories: {
      title: 'Raconter un voyage',
      blurb: 'Passé simple et passé composé à l\'oral : l\'exercice qui fait progresser.',
      steps: [
        { q: "Tell me about a trip you really enjoyed. Where did you go?", react: [R(/\b(canterbury|england|scotland|london|edinburgh|istanbul|sofia|spain)\b/, "That sounds like a great destination.")] },
        { q: "When did you go there?", react: [] },
        { q: "Who did you go with?", react: [R(/\b(family|kids|children|wife|friends|group|alone)\b/, "Good company makes any trip better.")] },
        { q: "What was the first thing you did when you arrived?", react: [] },
        { q: "What did you eat there? Did you like the food?", react: [R(/\b(delicious|good|great|loved|liked)\b/, "Food is half of the experience!")] },
        { q: "What was the funniest or most surprising moment?", react: [] },
        { q: "Did you speak English with local people? How did it go?", react: [R(/\b(easy|well|good|understood)\b/, "That is encouraging."), R(/\b(difficult|hard|accent|fast)\b/, "Accents can be tricky. Practice helps a lot.")] },
        { q: "Would you go back there? Why, or why not?", react: [] },
      ],
    },
  };

  const FILLERS = ["I see.", "Interesting.", "Okay, thank you for sharing that.", "That makes sense.", "Right.", "Good, go on."];
  const PRAISE = ["Perfect!", "Exactly right.", "Very good.", "Well done.", "That's it!"];
  const RETRY = ["Almost. Listen once more, then try again.", "Close. One more time, slowly."];
  const FREE_TOPICS = [
    "What is a skill you would like to learn this year?", "Describe your perfect weekend.", "What was the best meal you have ever had?",
    "Tell me about a person who inspired you.", "What would you change about your city?", "What do you usually do on a Friday evening?",
    "Tell me about a mistake that taught you something.", "What is your earliest memory of learning something new?",
  ];

  /* Commandes utiles pendant la conversation */
  function command(text) {
    const t = text.toLowerCase().trim();
    if (/\b(repeat|say that again|again please|pardon|sorry what)\b/.test(t)) return 'repeat';
    if (/\b(slower|more slowly|slow down)\b/.test(t)) return 'slower';
    if (/\b(i don'?t understand|what do you mean)\b/.test(t)) return 'simplify';
    if (/\b(stop|that'?s all|finish|goodbye|end the session)\b/.test(t) && t.split(/\s+/).length <= 6) return 'stop';
    if (/\b(skip|next question|next one)\b/.test(t)) return 'skip';
    if (/\b(and you|what about you|how about you)\b/.test(t)) return 'about-you';
    return null;
  }

  const api = { check, corrected, clauseFix, similarity, SCENARIOS, FILLERS, PRAISE, RETRY, FREE_TOPICS, command };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Engine = api;
})(typeof self !== 'undefined' ? self : this);
