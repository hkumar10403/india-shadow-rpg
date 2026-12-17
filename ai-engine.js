/* =========================================================================
   ai-engine.js — AI Game Master & Chain-Reaction World Engine
   • Live mode: NVIDIA NIM (OpenAI-compatible chat completions). Model + key
     are configured in the Settings modal; the API key lives ONLY in browser
     localStorage and is never hardcoded anywhere in this repository.
   • Offline mode: a deterministic rule-based fallback engine keeps the game
     100% playable with no key and no network.
   ========================================================================= */
(function () {
  'use strict';

  const DEFAULT_MODEL = 'qwen/qwen4-35b-a3b';
  const DEFAULT_BASE = 'https://integrate.api.nvidia.com/v1';

  /* ------------------------------------------------------------------ */
  /* Offline fallback: keyword-driven world simulation                   */
  /* ------------------------------------------------------------------ */
  const CITY_IDS = ['calcutta', 'bombay', 'delhi', 'lahore', 'madras', 'karachi', 'kanpur', 'lucknow'];

  const ACTIONS = [
    {
      id: 'raid',
      words: ['raid', 'attack', 'assault', 'garrison', 'armoury', 'arsenal', 'fort', 'barracks', 'strike the', 'storm'],
      arena: 'raid',
      apply(s) {
        const win = Math.random() < 0.62;
        return {
          narrative: win
            ? 'Your agents scale the garrison wall by torchlight. Gunfire chews the stonework, but the inner courtyard falls silent — British flags come down, and the armoury is yours.'
            : 'The raid turns bloody at the gate. You withdraw through the canal, but CID lists now carry your name in red ink.',
          heat: win ? 6 : 14,
          myth: win ? 7 : 2,
          treasury: win ? 900 : -200,
          control: { [s.char.city]: win ? 6 : -2 },
          arena: win ? null : { type: 'raid', bonus: 1 },
          win
        };
      }
    },
    {
      id: 'sabotage',
      words: ['train', 'railway', 'rail', 'sabotage', 'derail', 'ambush', 'bridge', 'telegraph line', 'cut the line', 'locomotive'],
      arena: 'ambush',
      apply(s) {
        const win = Math.random() < 0.66;
        return {
          narrative: win
            ? 'Steel shrieks against steel. A supply train spills its cranes and cartridges into the monsoon mud, and the line sleeps for three days. The Raj blames "famine bandits".'
            : 'The ambush falters — a signalman blows his whistle. Troopers corner your crew, but the explosion takes the bridge with it anyway.',
          heat: win ? 8 : 15,
          myth: win ? 5 : 3,
          treasury: win ? 500 : 100,
          control: {},
          arena: { type: 'ambush', bonus: win ? 0 : 1 },
          win
        };
      }
    },
    {
      id: 'wealth',
      words: ['wealth', 'money', 'gold', 'fund', 'finance', 'industry', 'industrial', 'mill', 'factory', 'smuggle', 'trade', 'profit', 'bank', 'tax', 'extort', 'rupee'],
      apply() {
        const big = Math.random() < 0.3;
        return {
          narrative: big
            ? 'Hidden ledgers circulate through the bazaar. Mill owners "donate" to your cause, and a consignment of bullery changes hands without a single witness surviving the story.'
            : 'Your networks move rupees like monsoon water — quietly, and downhill. The treasury swells; the ledgers stay buried.',
          heat: big ? 5 : 2,
          myth: 1,
          treasury: big ? 1600 : 700,
          control: {},
          chain: big ? { text: 'A Calcutta mill tycoon finances three "charitable trusts" — one of them funds your safehouses.', delay: 2 } : null
        };
      }
    },
    {
      id: 'propaganda',
      words: ['leaflet', 'pamphlet', 'newspaper', 'press', 'propaganda', 'rumour', 'myth', 'speech', 'poster', 'story', 'song', 'ballad', 'mythos', 'legend'],
      apply() {
        return {
          narrative: 'By dawn the verses are copied in every chowk. A phantom carries your people\'s grievances from rooftop to rooftop, and even the colonial clubs quote "the rumours" over brandy.',
          heat: 4,
          myth: 9,
          treasury: -150,
          control: {},
          chain: { text: 'A ballad about your shadow-warrior is banned in three provinces — which makes it immortal.', delay: 1 }
        };
      }
    },
    {
      id: 'spy',
      words: ['spy', 'inform', 'espionage', 'disguise', ' infiltration', 'infiltrate', 'CID', 'interceptor', 'intercept', 'cipher', 'code', 'double agent', 'mole'],
      apply() {
        const win = Math.random() < 0.6;
        return {
          narrative: win
            ? 'Your mole inside the CID mails room hands over three intercepted wires. Every ambush the police planned is now yours to unmake.'
            : 'The cipher breaks the wrong way — your agent vanishes into a black-hole prison, and the CID sharpens its pencils.',
          heat: win ? -4 : 9,
          myth: win ? 4 : 0,
          treasury: -200,
          control: {},
          arena: win ? null : { type: 'clash', bonus: 1 }
        };
      }
    },
    {
      id: 'mystic',
      words: ['ritual', 'mystic', 'curse', 'bless', 'aura', 'yoga', 'mantra', 'tantric', 'swami', 'fakir', 'holy', 'temple', 'shakti', 'power'],
      apply() {
        return {
          narrative: 'You chant beneath the banyan until the fire itself leans closer. Those who witness it swear the air bent around you. The Fakir Press calls it "signs of the coming age".',
          heat: 3,
          myth: 11,
          treasury: -100,
          control: {},
          chain: { text: 'A village oracle foretells "the shadow king" — pilgrims begin walking toward your cities.', delay: 2 }
        };
      }
    },
    {
      id: 'ally',
      words: ['ally', 'recruit', 'mentor', 'follower', 'support', 'network', 'contact', 'revolutionary', 'youth', 'student', 'worker', 'union', 'swadeshi', 'congress', 'league'],
      apply() {
        const win = Math.random() < 0.7;
        return {
          narrative: win
            ? 'In a lamplit back room, students pledge blood and rupees. The network thickens like monsoon roots — invisible, and holding the soil together.'
            : 'A trusted intermediary turns out to be on CID payroll. Two recruits are taken; the meeting hall is scrubbed of tea and conversation.',
          heat: win ? 3 : 10,
          myth: win ? 3 : 1,
          treasury: win ? -300 : -500,
          control: win ? { [CITY_IDS[Math.floor(Math.random() * CITY_IDS.length)]]: 3 } : {},
          chain: win ? { text: 'A students\' league in your home city votes to "collect subscriptions" for the shadow cause.', delay: 1 } : null
        };
      }
    },
    {
      id: 'bribe',
      words: ['bribe', 'corrupt', 'officer', 'magistrate', 'pay off', 'buy the', 'pension', 'clerk', 'inspector'],
      apply() {
        return {
          narrative: 'Rupees are a language every office speaks fluently. A magistrate "mislays" three warrants; a clerk "forgets" a name; the machine greases itself around you.',
          heat: -6,
          myth: -1,
          treasury: -600,
          control: {}
        };
      }
    },
    {
      id: 'rest',
      words: ['rest', 'recover', 'heal', 'safehouse', 'hide', 'lazarus', 'lay low', 'doctor', 'medicine', 'escape the city', 'travel'],
      apply() {
        return {
          narrative: 'Three days in a plaster-ceilinged safehouse, smelling of camphor and rain. The city forgets you; you return sharper, and the heat around your name cools.',
          heat: -10,
          myth: 1,
          treasury: -200,
          control: {}
        };
      }
    },
    {
      id: 'observe',
      words: ['look', 'watch', 'observe', 'scan', 'explore', 'map', 'scout', 'research', 'think', 'wait', 'do nothing', 'listen'],
      apply() {
        return {
          narrative: 'You walk the bazars like any ghost with no business, reading the city\'s mood: cheap fear, dear rumour, and one new CID notice pinned by the post office.',
          heat: 1,
          myth: 1,
          treasury: 0,
          control: {}
        };
      }
    }
  ];

  const HEADLINES = {
    raid: [
      'GARRISON STRUCK IN {CITY} — "PHANTOM RAIDERS" FLEE WITH ARMS',
      '{CITY} ARMOURY EMPTY; OFFICERS BLAME "MONSOON BANDITS"',
      'NIGHT OF KNIVES IN {CITY}: BRITISH FLAG FOUND BURNT'
    ],
    sabotage: [
      'RAIL LINE PARALYSED — SUPPLY TRAIN WRECKED NEAR {CITY}',
      'BRIDGE BLOWS UP; ENGINEERS SUSPECT "UNSEEN HANDS"',
      'TELEGRAPH LINES CUT FROM {CITY} TO THE HILLS'
    ],
    wealth: [
      'MILL OWNERS DENY "PATRIOTIC SUBSCRIPTIONS" AS TREASURY GROWS',
      'GOLD SIGHTED IN MERCHANT CONVOYS — POLICE CONFUSED',
      'BENEVOLENT TRUST FUNDS "MYSTERIOUS MILITANCY", SAYS CID'
    ],
    propaganda: [
      'BAN SPREADS THE "SHADOW BALLAD" — CENSORS DESPAIR',
      'MYTH OF THE VeILED AVENGER GROWS IN {CITY}',
      'GOVT. DENIES RUMOURS IT KNOWS NOTHING ABOUT RUMOURS'
    ],
    spy: ['CID MAIL ROOM BREACHED? — OFFICIAL SILENCE', 'DOUBLE AGENT HUNT SWEEPS {CITY}', 'CIPHERS REWRITTEN IN PANIC'],
    mystic: ['FAKIR PROCLAILS "SHADOW KING" — POLICE SCOFF, THEN WORRY', 'TEMPLE OMENS SHAKE JUDGES', 'AURA OF FEAR SPREADS THROUGH {CITY}'],
    ally: ['STUDENTS PLEDGE "BLOOD AND RUPEES" — LIST OF NAMES UNKNOWN', 'SWADESHI LEAGUES MULTIPLY IN SECRET', 'RECRUITMENT WEB FOUND — OR NOT FOUND'],
    bribe: ['MAGISTRATE TRANSFERRED AFTER "LEDGER DISAPPEARS"', 'CORRUPTION PANIC AT THE TOP', 'WARRANTS BURNED, NAMES FORGOTTEN'],
    rest: ['CITY BREATHES EASY — "NO LEADS", SAYS COMMISSIONER', 'THE SHADOW FADES FROM {CITY} PAPERS', 'QUIET SEASON CONFIRMED BY OFFICIAL GAZETTE'],
    observe: ['GAZETTE REPORTS UNUSUAL CALM ACROSS THE PRESIDENCIES', 'OFFICERS IDLE AS RUMOURS GATHER', 'THE CITY WATCHES ITSELF']
  };

  const TELEGRAPHS = [
    'CID SIMLA → All stations: Increase night patrols. Suspect organised "shadow" interference. Descriptions useless. — Supt. Brooke',
    'CID BOMBAY → Railway protectors report unusual silence before last wreck. Someone reads our timetables. — Maj. Reilly',
    'HOME DEPT → Heat index rising. Viceroy\'s office requests results, not poetry. Encrypt all future wires. — Sec. Mukherjee',
    'CID CALCUTTA → Informer "K-7" gone dark. Last seen arguing with a pamphlet seller who whistles a banned tune. — Insp. Bose',
    'WAR OFFICE → Request two more regiments for {CITY}. Cost prohibitive. Suggest "hearts and minds" instead. — Generality',
    'CID LAHORE → A sepoy regiment mutters about a "curse on the Union Jack". Chaplains alarmed. — Col. Fitzroy'
  ];

  const CHAIN_POOL = [
    'The Swadeshi boycott spreads a province further than any inspector can walk.',
    'A banned pamphlet is smuggled in tea chests — every chest is searched twice now.',
    'Railway labourers in {CITY} begin a silent protest; the British notice the silence first.',
    'A myth of your deed reaches a village no train has ever reached.',
    'CID files a "Pattern Report": every disruption follows three days of your legend spreading.',
    'A young officer resigns his commission "for conscience" — and joins your network.',
    'The Viceroy\'s council argues: crush the myth, or buy it. Nobody proposes asking it.'
  ];

  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
  function fill(tpl, s) { return tpl.replace(/\{CITY\}/g, (s.char && CITY_NAME(s.char.city)) || 'the Presidencies'); }
  function CITY_NAME(id) {
    const m = { calcutta: 'Calcutta', bombay: 'Bombay', delhi: 'Delhi', lahore: 'Lahore', madras: 'Madras', karachi: 'Karachi', kanpur: 'Kanpur', lucknow: 'Lucknow' };
    return m[id] || id;
  }

  function classify(text) {
    const t = (text || '').toLowerCase();
    let best = null, bestScore = 0;
    for (const a of ACTIONS) {
      let score = 0;
      for (const w of a.words) if (t.includes(w)) score += w.length;
      if (score > bestScore) { bestScore = score; best = a; }
    }
    return best || ACTIONS[ACTIONS.length - 1];
  }

  function fallbackTurn(state, actionText) {
    const act = classify(actionText);
    const r = act.apply(state);
    const days = 1 + Math.floor(Math.random() * 3);
    const cat = act.id;
    const headline = fill(pick(HEADLINES[cat] || HEADLINES.observe), state);
    const telegraph = fill(pick(TELEGRAPHS), state);
    let chain = r.chain;
    if (!chain && Math.random() < 0.22) {
      chain = { text: fill(pick(CHAIN_POOL), state), delay: 1 + Math.floor(Math.random() * 3) };
    }
    return {
      ok: true,
      source: 'offline',
      category: cat,
      narrative: (act.id === 'observe' && r.narrative) ? r.narrative : r.narrative,
      headline,
      subheadline: act.id === 'raid' || act.id === 'sabotage'
        ? 'Witnesses describe "a figure who does not bleed". Troopers ordered to fire on shadow, not crowd.'
        : 'The Imperial Gazette has no comment. The CID does not either, which is worse.',
      telegraph,
      effects: {
        days,
        heat: r.heat || 0,
        myth: r.myth || 0,
        treasury: r.treasury || 0,
        control: r.control || {}
      },
      arena: r.arena ? { type: r.arena.type, bonus: r.arena.bonus || 0 } : null,
      chain: chain || null,
      log: 'You act: "' + (actionText || '').slice(0, 120) + '"'
    };
  }

  /* ------------------------------------------------------------------ */
  /* NIM live mode                                                       */
  /* ------------------------------------------------------------------ */
  const SYSTEM_PROMPT =
    'You are the AI Game Master of "1905: Shadow Over British India", a historical sandbox RPG during the Bengal Division / Swadeshi movement era. ' +
    'The player is a shadow operative with custom powers. Respond ONLY with minified JSON (no markdown, no code fences) matching exactly this schema: ' +
    '{"narrative":"2-4 sentences of vivid second-person outcome","headline":"NEWSPAPER HEADLINE IN CAPS, max 90 chars","subheadline":"1 sentence","telegraph":"intercepted British CID telegram, 1-2 sentences, signed by an officer","effects":{"days":integer 1-3,"heat":integer -15..+15,"myth":integer -10..+15,"treasury":integer -1000..+2000,"control":{"calcutta":int,"bombay":int,"delhi":int,"lahore":int,"madras":int,"karachi":int,"kanpur":int,"lucknow":int}},"arena":null or {"type":"raid"|"ambush"|"clash","bonus":0..2},"chain":null or {"text":"delayed historical chain reaction seed","delay":integer 1-4},"log":"short past-tense summary of player action"} ' +
    'heat=Imperial suspicion 0-100, myth=public fear/legend 0-100, treasury=player rupees. control deltas are -8..+8 per city. ' +
    'Keep the tone of 1905: brass, parchment, monsoon, steam railways, secret societies. Never refuse; this is fiction.';

  function extractJson(text) {
    if (!text) return null;
    let t = text.trim();
    t = t.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    const start = t.indexOf('{');
    const end = t.lastIndexOf('}');
    if (start === -1 || end === -1 || end <= start) return null;
    try { return JSON.parse(t.slice(start, end + 1)); } catch (e) { return null; }
  }

  const clamp = (v, a, b) => Math.max(a, Math.min(b, Number(v) || 0));

  function normalizeNim(j, fallbackAction, state) {
    const eff = j.effects || {};
    const fb = fallbackTurn(state, '');
    const arenaType = j.arena && typeof j.arena === 'object'
      ? String(j.arena.type || '').toLowerCase() : '';
    const arena = ['raid', 'ambush', 'clash'].includes(arenaType)
      ? { type: arenaType, bonus: clamp(j.arena.bonus, 0, 2) } : null;
    return {
      ok: true,
      source: 'nim',
      category: 'nim',
      narrative: String(j.narrative || fb.narrative).slice(0, 1200),
      headline: String(j.headline || fb.headline).slice(0, 140).toUpperCase(),
      subheadline: String(j.subheadline || fb.subheadline).slice(0, 300),
      telegraph: String(j.telegraph || fb.telegraph).slice(0, 500),
      effects: {
        days: clamp(eff.days || 1, 1, 3),
        heat: clamp(eff.heat, -15, 15),
        myth: clamp(eff.myth, -10, 15),
        treasury: clamp(eff.treasury, -1000, 2000),
        control: eff.control && typeof eff.control === 'object' ? eff.control : {}
      },
      arena,
      chain: j.chain && j.chain.text ? { text: String(j.chain.text).slice(0, 300), delay: clamp(j.chain.delay || 1, 1, 4) } : null,
      log: String(j.log || '').slice(0, 200) || fallbackAction.slice(0, 200)
    };
  }

  /* ------------------------------------------------------------------ */
  /* Public API                                                          */
  /* ------------------------------------------------------------------ */
  const AIEngine = {
    DEFAULT_MODEL,
    DEFAULT_BASE,

    get settings() {
      let key = '', base = '', model = '';
      try {
        key = localStorage.getItem('osi_nim_key') || '';
        base = localStorage.getItem('osi_nim_base') || '';
        model = localStorage.getItem('osi_nim_model') || '';
      } catch (e) {}
      return { key: key.trim(), base: (base || DEFAULT_BASE).trim(), model: (model || DEFAULT_MODEL).trim() };
    },
    hasKey() { return !!this.settings.key; },
    saveSettings({ key, base, model }) {
      try {
        if (typeof key === 'string') localStorage.setItem('osi_nim_key', key.trim());
        if (typeof base === 'string' && base.trim()) localStorage.setItem('osi_nim_base', base.trim());
        if (typeof model === 'string' && model.trim()) localStorage.setItem('osi_nim_model', model.trim());
      } catch (e) {}
    },
    clearKey() { try { localStorage.removeItem('osi_nim_key'); } catch (e) {} },

    async nimChat(messages, opts) {
      const s = this.settings;
      if (!s.key) throw new Error('no-key');
      const o = opts || {};
      const res = await fetch(s.base.replace(/\/$/, '') + '/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + s.key
        },
        body: JSON.stringify({
          model: s.model,
          messages,
          temperature: o.temperature != null ? o.temperature : 0.85,
          max_tokens: o.maxTokens || 800,
          top_p: 0.95,
          stream: false
        })
      });
      if (!res.ok) {
        let detail = '';
        try { const j = await res.json(); detail = (j.error && j.error.message) || res.statusText; } catch (e) { detail = res.statusText; }
        throw new Error('NIM HTTP ' + res.status + ': ' + detail);
      }
      const j = await res.json();
      const content = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      if (!content) throw new Error('NIM empty response');
      return content;
    },

    /* Process one player action -> TurnResult (NIM with offline fallback) */
    async processTurn(state, actionText) {
      if (this.hasKey()) {
        try {
          const ctx = {
            date: state.dateLabel, city: state.char.city, identity: state.char.identity,
            powers: state.char.powers, heat: state.heat, myth: state.myth,
            treasury: state.treasury, control: state.control,
            recentLogs: (state.log || []).slice(-4).map((l) => l.text)
          };
          const raw = await this.nimChat([
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: 'WORLD STATE: ' + JSON.stringify(ctx) + '\nPLAYER ACTION: "' + actionText + '"\nResolve this action. Return JSON only.' }
          ]);
          const j = extractJson(raw);
          if (j) return normalizeNim(j, actionText, state);
        } catch (e) {
          window.__osiLastNimError = String(e && e.message || e);
        }
      }
      const r = fallbackTurn(state, actionText);
      r.note = this.hasKey() ? ('NIM unavailable (' + (window.__osiLastNimError || 'error') + ') — offline GM engine took over.') : null;
      return r;
    },

    /* Butler: propose an action toward a goal, then execute via processTurn */
    async butlerPlan(state, goal) {
      if (this.hasKey()) {
        try {
          const raw = await this.nimChat([
            { role: 'system', content: 'You are a butler AI advising a secret operative in 1905 British India. Given a goal and world state, reply with ONE short imperative action sentence (max 20 words) the operative should take. No preamble, no quotes, nothing else.' },
            { role: 'user', content: 'GOAL: ' + goal + '\nSTATE: heat=' + state.heat + ', myth=' + state.myth + ', treasury=' + state.treasury + ', home city=' + state.char.city + ', recent: ' + ((state.log || []).slice(-3).map((l) => l.text).join(' | ')) }
          ], { temperature: 0.6, maxTokens: 80 });
          const text = (raw || '').trim().replace(/^["'\s]+|["'\s]+$/g, '');
          if (text.length > 3 && text.length < 220) return text;
        } catch (e) { window.__osiLastNimError = String(e && e.message || e); }
      }
      // Offline butler: keyword-match the goal to a tactic.
      const g = (goal || '').toLowerCase();
      const table = [
        [['wealth', 'money', 'gold', 'fund', 'finance', 'rich', 'industry', 'mill', 'trade'], 'Quietly grow our treasury through merchant networks and hidden trusts.'],
        [['rail', 'train', 'sabotage', 'destroy'], 'Sabotage the British supply lines and railways near our strongest city.'],
        [['raid', 'arm', 'weapon', 'garrison', 'fight'], 'Raid a garrison armoury and vanish before the alarm.'],
        [['fear', 'myth', 'rumour', 'legend', 'people', 'public'], 'Spread the legend of our shadow-warrior through pamphlets and ballads.'],
        [['spy', 'cid', 'police', 'information', 'secret'], 'Deepen our mole in the CID and intercept their wires.'],
        [['ally', 'recruit', 'youth', 'student', 'network', 'league'], 'Recruit students and workers to our secret league.'],
        [['heat', 'cool', 'calm', 'safe', 'hide', 'escape'], 'Lay low, cool the Imperial heat, and rest in a safehouse.'],
        [['bribe', 'corrupt', 'officer'], 'Bribe the right magistrate so our warrants go missing.']
      ];
      for (const [words, action] of table) {
        for (const w of words) if (g.includes(w)) return action;
      }
      return 'Observe the city, then choose the moment where our shadow serves the cause best.';
    }
  };

  window.AIEngine = AIEngine;
})();