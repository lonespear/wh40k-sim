/* =====================================================================
   roster.js — the full New Recruit / Listhammer text roster format
   ---------------------------------------------------------------------
   This is the richest list format in circulation and the one tournament
   sites publish. Unlike the short text export, it carries per-unit points,
   every model profile with its count, that profile's wargear, which units
   are attached to which, and which character bears which enhancement:

       Smells fishy with pointy ears in Bedburg.        <- title (optional)
                                                        <- blank
       T'au Empire                                      <- faction
       Retaliation Cadre (3 Detachment Points)          <- detachment(s) + DP
       Purge the Foe                                    <- Force Disposition
       Strike Force (2,000 Points)                      <- battle size + limit

       ATTACHED UNITS                                   <- section = battlefield role

       Attached unit 1

       Commander Farsight (70 Points)
       • Attached as: Leader (Character)
       • Warlord
       • 1x Dawn Blade                                  <- wargear (no sub-bullets)

       Crisis Fireknife Battlesuits (100 Points)
       • Attached as: Bodyguard ()
       • 1x Crisis Fireknife Shas'vre                   <- a MODEL: has sub-bullets
       ◦ 1x Battlesuit fists                            <- that model's wargear
       • 2x Crisis Fireknife Shas'ui
       ◦ 4x Plasma rifle

   A `• Nx thing` line is a model profile when `◦` lines follow it, and plain
   wargear otherwise. That one rule is what separates "10 Infractors" from
   "1x Bolt Pistol", and it is the only ambiguity in the format.

   New Recruit localises its exports, so the corpus contains Spanish, French
   and German rosters. Every keyword this parser matches on has its
   translations listed beside it.
   ===================================================================== */

const ROSTER = (() => {

  /* ---------- localised vocabulary (en / es / fr / de) ---------- */
  /* "pts" is the abbreviation half the exporters use, and leaving it out of
     this list was worth 29 of the 503 cached tournament lists: their unit
     headers read "Marneus Calgar in Armour of Antilochus (140 pts)", splitHead
     rejected every one of them, and the whole roster parsed to zero units
     without a single warning that named the cause. The WTC regexes accepted
     "pts" all along, which is why those lists' HEADER totals read fine while
     their bodies came back empty. */
  const WORD_POINTS = /\b(pts?|points?|puntos?|punkte|points\.)\b/i;
  const DETACH_PTS = /\((\d+)\s*(?:detachment points?|puntos? de destacamento|points? de d[ée]tachement|abkommandierungspunkte|kontingentspunkte)\)/i;
  const ATTACHED_AS = /^(?:attached as|adjuntado como|attach[ée] comme|angeschlossen als)\s*:\s*(.*)$/i;
  const ENHANCEMENTS = /^(?:enhancements?|mejoras?|am[ée]liorations?|verbesserungen?)\s*:\s*(.*)$/i;
  const WARLORD = /^(?:warlord|se[ñn]or de la guerra|seigneur de guerre|kriegsherr)$/i;
  const ATTACHED_UNIT_HEAD = /^(?:attached unit|unidad adjunta|unit[ée] attach[ée]e|angeschlossene einheit)\s*\d*$/i;

  const SIZES = {
    'combat patrol': 500, 'incursion': 1000, 'strike force': 2000, 'onslaught': 3000,
    'patrulla de combate': 500, 'incursión': 1000, 'fuerza de choque': 2000, 'ataque': 3000,
    'patrouille de combat': 500, 'force de frappe': 2000,
    'kampfpatrouille': 500, 'angriffstruppe': 2000, 'einsatzverband': 2000,
    'sturmtrupp': 2000, 'incursione': 1000, "forza d'attacco": 2000
  };

  const DISPOSITIONS = {
    'take and hold': 'Take and Hold', 'purge the foe': 'Purge the Foe',
    'disruption': 'Disruption', 'reconnaissance': 'Reconnaissance',
    'priority assets': 'Priority Assets',
    // es
    'ocupar y mantener': 'Take and Hold', 'purgar al enemigo': 'Purge the Foe',
    'alteración': 'Disruption', 'reconocimiento': 'Reconnaissance',
    'activos prioritarios': 'Priority Assets',
    // de
    'einnehmen und halten': 'Take and Hold', 'den feind säubern': 'Purge the Foe',
    'störung': 'Disruption', 'aufklärung': 'Reconnaissance'
  };

  // section headers double as battlefield roles
  const SECTIONS = {
    'characters': 'Character', 'character': 'Character',
    'personajes': 'Character', 'personaje': 'Character',
    'personnages': 'Character', 'charaktermodelle': 'Character',
    'battleline': 'Battleline', 'linientruppen': 'Battleline',
    'línea de batalla': 'Battleline', 'ligne de bataille': 'Battleline',
    'dedicated transports': 'Transport', 'transportes dedicados': 'Transport',
    'transports dédiés': 'Transport', 'zugewiesene transporter': 'Transport',
    'other datasheets': 'Infantry', 'otras hojas de datos': 'Infantry',
    'autres fiches techniques': 'Infantry', 'andere datenblätter': 'Infantry',
    'allied units': 'Infantry', 'unidades aliadas': 'Infantry',
    'attached units': 'Attached', 'unidades adjuntas': 'Attached',
    'unités attachées': 'Attached', 'angeschlossene einheiten': 'Attached',
    'attached': 'Attached'
  };

  const AND = /\s+(?:and|y|et|und)\s+/i;

  const norm = s => String(s || '').trim().toLowerCase()
    .replace(/[‘’]/g, "'").replace(/\s+/g, ' ');

  /** "2,000" / "2.000" / "1 995" -> 2000 */
  const num = s => {
    const t = String(s).replace(/[., \s](?=\d{3}\b)/g, '');
    const m = /-?\d+/.exec(t);
    return m ? +m[0] : null;
  };

  /** "Wolf Guard Terminators (365 Points)" -> {name, points} */
  const HEAD = /^(.*?)\s*[(\[]\s*(\d[\d.,  ]*)\s*([A-Za-zÀ-ſ.]+)\s*[)\]]\s*$/;
  function splitHead(line) {
    const m = HEAD.exec(line);
    if (!m || !WORD_POINTS.test(m[3])) return null;
    return { name: m[1].trim(), points: num(m[2]) };
  }

  const BULLET = /^[•●*\-]\s*(.*)$/;      // • ● * -
  const SUB    = /^[◦▪·‣]\s*(.*)$/;  // ◦ ▪ · ‣
  const COUNT  = /^(\d+)\s*[x×]\s*(.+)$/i;

  function looksLikeRoster(text) {
    const s = String(text || '');
    return looksLikeWtc(s) || DETACH_PTS.test(s) ||
           (/[•◦]/.test(s) && /\(\s*\d+\s*(points?|puntos?|punkte)\s*\)/i.test(s));
  }


  /* ===================================================================
     The other format in circulation: the WTC / GW-app export. Everything
     about a unit is on one line, and the header is a labelled block.

         +++++++++++++++++++++++++++++++++++++
         + FACTION KEYWORD: Imperium - Astra Militarum
         + DETACHMENT: Abhuman Auxiliaries, Steel Hammer
         + TOTAL ARMY POINTS: 1990pts
         + WARLORD: Char7: Banesword
         + ENHANCEMENT: Exemplar of Duty (on Char2: Commissar)
         +++++++++++++++++++++++++++++++++++++

         Char7: 1x Banesword (480 pts): Warlord, 2x Lascannon, Quake cannon
         Enhancement: Battalion Commander (+30 pts)

         Leader of : 3x Bullgryn Squad (90 pts)
         • 1x Bullgryn Bone 'ead: Brute shield, Bullgryn maul
         • 2x Bullgryn: 2 with Brute shield, Bullgryn maul

     "Leader of :" ties the squad to the character above it, which is the
     same leader/bodyguard pairing the other format spells out longhand.
     =================================================================== */
  const WTC_FIELD = /^\+\s*([A-Z][A-Z ]+?)\s*:\s*(.*)$/;
  // the label is "Char7:" in one exporter and "[L1]:" / "[C2]:" in another
  const WTC_UNIT = /^(?:\[?([A-Za-z]{1,6}\d*)\]?\s*:\s*)?(\d+)\s*[x×]\s*(.+?)\s*\((\d+)\s*(?:pts|points?|puntos?|punkte)\)\s*:?\s*(.*)$/i;
  const WTC_LEADER_OF = /^leader of\s*:?\s*/i;
  const WTC_ENH = /^enhancements?\s*:\s*(.+?)\s*(?:\(\+?(\d+)\s*(?:pts|points?)\))?\s*$/i;

  function looksLikeWtc(text) {
    return /^\+\s*(FACTION KEYWORD|DETACHMENT|TOTAL ARMY POINTS)/im.test(String(text || ''));
  }

  function parseWtc(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    const R = {
      source: 'roster-wtc', title: null, faction: null, detachments: [],
      detachmentText: '', detachmentPoints: null, disposition: null,
      battleSize: null, points: null, units: [], warnings: []
    };
    let unit = null, model = null, pendingLeader = null;

    const flush = () => {
      if (!unit) return;
      const fromProfiles = unit.profiles.reduce((s, p) => s + p.count, 0);
      /* Same inference as the other dialect's flush(): where no model profiles
         were listed, the largest wargear count is a lower bound on the squad.
         The header count here is the number of ENTRIES ("1x Beast Snagga Boyz"),
         not the number of models, so it must not win over the wargear. */
      const fromWargear = (unit.wargear || []).reduce((m, w) => Math.max(m, w.count || 0), 0);
      unit.models = fromProfiles || fromWargear || unit.models || 1;
      unit.modelsInferred = !fromProfiles && fromWargear > 0;
      R.units.push(unit);
      unit = null; model = null;
    };

    for (const raw of lines) {
      const t = raw.trim();
      if (!t || /^\++$/.test(t)) continue;

      const f = WTC_FIELD.exec(t);
      if (f) {
        const key = f[1].trim().toUpperCase(), val = f[2].trim();
        if (key.startsWith('FACTION')) {
          // "Imperium - Astra Militarum" -> the part after the grand alliance
          R.faction = val.split(/\s+-\s+/).pop().trim();
        } else if (key.startsWith('DETACHMENT')) {
          R.detachmentText = val;
          R.detachments = val.split(/,|\band\b/i).map(x => x.replace(/\([^)]*\)/g, '').trim())
                             .filter(Boolean);
        } else if (key.startsWith('TOTAL ARMY POINTS')) {
          R.points = num(val);
        } else if (key.startsWith('FORCE DISPOSITION') || key === 'DISPOSITION') {
          R.disposition = DISPOSITIONS[norm(val)] || val || null;
        } else if (key.startsWith('PLAYER')) {
          R.title = R.title || val;
        }
        continue;
      }

      const bul = BULLET.exec(t);
      if (bul && unit) {
        const body = bul[1].trim();
        const c = /^(\d+)\s*[x×]\s*([^:]+?)\s*:\s*(.*)$/.exec(body);
        if (c) {
          model = { name: c[2].trim(), count: +c[1], wargear: splitWargear(c[3]) };
          unit.profiles.push(model);
        } else {
          unit.wargear.push({ n: body, count: 1 });
        }
        continue;
      }

      const enh = WTC_ENH.exec(t);
      if (enh && unit && !/^\+/.test(t)) {
        unit.enhancement = enh[1].trim();
        // "Enhancement: Battalion Commander (+30 pts)" states its own price, and
        // throwing it away meant looking it up again -- badly, since the name is
        // often localised or carries a parenthetical the army data does not.
        if (enh[2]) unit.enhancementPoints = +enh[2];
        continue;
      }

      let line = t, leaderOf = false;
      if (WTC_LEADER_OF.test(line)) { leaderOf = true; line = line.replace(WTC_LEADER_OF, ''); }

      const u = WTC_UNIT.exec(line);
      if (u) {
        flush();
        // Char7 / [L1] / [C2] all mark a character; a bare "5x Strike Squad" does not
        const isChar = /^(char|l|c|hq)\d*$/i.test(u[1] || '');
        unit = {
          name: u[3].trim(), points: +u[4],
          role: isChar ? 'Character' : null, section: isChar ? 'Character' : 'Infantry',
          models: +u[2], profiles: [], wargear: splitWargear(u[5]),
          attachedAs: isChar ? 'leader' : (leaderOf ? 'bodyguard' : null),
          enhancement: null, warlord: /\bwarlord\b/i.test(u[5] || ''), group: null
        };
        if (leaderOf && pendingLeader) {
          unit.group = pendingLeader.group || (pendingLeader.group = { leader: pendingLeader, members: [] });
          unit.group.members.push(unit);
        }
        if (isChar) pendingLeader = unit;
        model = null;
        continue;
      }
    }
    flush();

    R.unitPoints = R.units.reduce((s, u) => s + (u.points || 0), 0);
    R.enhancements = R.units.filter(u => u.enhancement)
      .map(u => ({ name: u.enhancement, unit: u.name }));
    for (const u of R.units) if (!u.role) u.role = 'Infantry';
    if (R.points && R.points >= 400) {
      R.battleSize = [500, 1000, 2000, 3000].reduce(
        (best, sz) => Math.abs(sz - R.points) < Math.abs(best - R.points) ? sz : best, 2000);
    }
    if (!R.units.length) R.warnings.push('no units found');
    return R;
  }

  /** "Warlord, 2x Lascannon, Quake cannon" -> [{n, count}] */
  function splitWargear(s) {
    return String(s || '').split(',').map(x => x.trim()).filter(Boolean)
      .map(x => {
        const c = /^(\d+)\s*(?:x|with)\s*(.+)$/i.exec(x);
        return c ? { n: c[2].trim(), count: +c[1] } : { n: x, count: 1 };
      })
      .filter(w => !/^(warlord|character upgrade)$/i.test(w.n));
  }

  /* ------------------------------------------------------------------ */
  function parseBulleted(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    const R = {
      source: 'roster-text', title: null, faction: null, detachments: [],
      detachmentText: '',
      detachmentPoints: null, disposition: null, battleSize: null, points: null,
      units: [], warnings: []
    };

    /* ---- header ----------------------------------------------------
       Runs to the first section heading. It is NOT one field per line: the
       detachment name wraps freely, and a chapter/sub-faction line may sit
       between the faction and the detachment. So anchor on the two lines that
       are unambiguous -- the one carrying "(N Detachment Points)" and the one
       naming a battle size -- and treat everything between the faction and the
       detachment-points line as detachment text.

           Through ice and war we cleanse you cowards (1,995 puntos)   title
           Space Marines                                              faction
           Lobos Espaciales                                           sub-faction
           Leyendas y canciones                                       detachment,
           de las Sagas y Saga of the Great Wolf (3 puntos de ...)     wrapped
           Ocupar y mantener                                          disposition
           Fuerza de Choque (2,000 Points)                            battle size
       ------------------------------------------------------------------ */
    // The header is one blank-line-delimited paragraph -- the one carrying
    // "(N Detachment Points)". Anchoring on the paragraph rather than "the top
    // of the file" matters because players write fiction above their lists;
    // one Adeptus Mechanicus roster opens with eighteen lines of short story.
    const paras = [];
    {
      let cur = null;
      for (let k = 0; k < lines.length; k++) {
        const t = lines[k].trim();
        if (!t) { cur = null; continue; }
        if (!cur) { cur = { start: k, lines: [] }; paras.push(cur); }
        cur.lines.push(t);
        cur.end = k;
      }
    }
    let hp = paras.find(p => p.lines.some(t => DETACH_PTS.test(t)));
    // no detachment line at all: fall back to the first paragraph that names a
    // battle size, else the first paragraph
    if (!hp) hp = paras.find(p => p.lines.some(t => {
      const h = splitHead(t); return h && SIZES[norm(h.name)] != null;
    })) || paras[0];

    const headerLines = hp ? hp.lines.slice() : [];
    let i = hp ? hp.end + 1 : 0;

    // a title above the header paragraph, if the author gave one
    for (const p of paras) {
      if (p === hp) break;
      for (const t of p.lines) {
        const h = splitHead(t);
        if (h && SIZES[norm(h.name)] == null) { R.title = h.name; break; }
      }
      if (R.title) break;
    }

    let dpIdx = -1, sizeIdx = -1, dispIdx = -1, titleIdx = -1;
    headerLines.forEach((t, k) => {
      if (dpIdx < 0 && DETACH_PTS.test(t)) dpIdx = k;
      const h = splitHead(t);
      if (h) {
        if (SIZES[norm(h.name)] != null) {
          if (sizeIdx < 0) { sizeIdx = k; R.battleSize = SIZES[norm(h.name)]; R.points = h.points; }
        } else if (titleIdx < 0) { titleIdx = k; if (!R.title) R.title = h.name; }
      }
      if (dispIdx < 0 && DISPOSITIONS[norm(t)]) { dispIdx = k; R.disposition = DISPOSITIONS[norm(t)]; }
    });

    if (dpIdx >= 0) {
      const dp = DETACH_PTS.exec(headerLines[dpIdx]);
      R.detachmentPoints = +dp[1];
    }

    // the faction is the first line that is none of the above
    const taken = new Set([dpIdx, sizeIdx, dispIdx, titleIdx].filter(k => k >= 0));
    let facIdx = -1;
    for (let k = 0; k < headerLines.length; k++) {
      if (taken.has(k)) continue;
      if (dpIdx >= 0 && k > dpIdx) continue;
      facIdx = k; R.faction = headerLines[k]; break;
    }
    if (R.faction == null && headerLines.length) {
      R.faction = headerLines[titleIdx === 0 ? Math.min(1, headerLines.length - 1) : 0];
    }

    // everything between the faction and the detachment-points line is the
    // detachment text, wraps and sub-faction included
    if (dpIdx > facIdx && facIdx >= 0) {
      R.detachmentText = headerLines.slice(facIdx + 1, dpIdx + 1)
        .filter((_, k) => !taken.has(facIdx + 1 + k) || facIdx + 1 + k === dpIdx)
        .join(' ')
        .replace(DETACH_PTS, '')
        .replace(/\s+/g, ' ').trim();
      R.detachments = R.detachmentText.split(AND).map(x => x.trim()).filter(Boolean);
    }

    /* ---- body ---- */
    let section = 'Infantry', unit = null, model = null, group = null;
    let modelIndent = -1;

    /* Indentation is load-bearing in this dialect and nowhere else.
       New Recruit's long export nests a squad three levels deep and reuses the
       SAME bullet glyph at every level, so the only thing separating a model
       profile from that model's wargear is how far the line is indented:

           Eradicator Squad (180 points)
           • Attached as: Bodyguard
             • 1x Eradicator Sergeant      <- a model profile...
               • 1x Bolt pistol            <- ...because its children are bulleted
                 1x Close combat weapon
             • 5x Eradicator               <- another model profile
               • 5x Bolt pistol

       while a single-model unit looks almost identical but its children are NOT
       bulleted, which is what makes them wargear rather than profiles:

           Apothecary Biologis (85 points)
           • Attached as: Support (Character)
             • 1x Absolvor bolt pistol     <- wargear, not a profile
               1x Close combat weapon                                          */
    const indentOf = s => /^\s*/.exec(s)[0].length;
    const peek = (k) => {
      for (let j = k + 1; j < lines.length; j++) {
        const s = lines[j];
        if (!s.trim()) continue;
        return { ind: indentOf(s), t: s.trim() };
      }
      return null;
    };

    /* Some exports of the same dialect carry no indentation at all -- every line
       is flush left, bullets included:

           Purifier Squad (280 points)
           • Attached as: Bodyguard
           • 1x Knight of the Flame     <- a model profile
           • 1x Nemesis force weapon    <- that model's first weapon
           1x Purifying Flame           <- ...and the rest, unbulleted
           1x Storm bolter
           • 9x Purifier                <- the other model profile

       Indentation cannot separate profile from wargear here, but the shape
       still can: a profile is followed by a BULLETED line, whereas a wargear
       bullet is followed by BARE continuation lines. That rule is only safe for
       a unit that actually has bare continuation lines -- without them, two
       plain wargear bullets in a row would be misread as models -- so the block
       is checked first. */
    const blockHasBareLines = (k) => {
      for (let j = k; j < lines.length; j++) {
        const s = lines[j], t2 = s.trim();
        if (!t2) continue;
        if (SECTIONS[norm(t2)] || ATTACHED_UNIT_HEAD.test(t2)) return false;
        const isBul = BULLET.test(t2) || SUB.test(t2);
        if (!isBul) {
          const h = splitHead(t2);
          if (h && h.name && h.points != null) return false;   // next unit header
          if (COUNT.test(t2)) return true;
        }
      }
      return false;
    };
    let bareBlock = false;

    const flush = () => {
      if (!unit) return;
      // models: sum the profile counts when the roster lists them...
      const fromProfiles = unit.profiles.reduce((s, p) => s + p.count, 0);
      /* ...but most tournament exports do not. They print a squad as a header
         and a flat wargear list:

             Beast Snagga Boyz (85 points)
               9x Choppa
               9x Slugga
               1x Nob's big choppa

         with no model profile anywhere, so `fromProfiles` is 0 and every squad
         in the corpus was coming through as a single model. Every model carries
         a body weapon, so the largest wargear count is a sound LOWER BOUND on
         the squad size. It is only a bound -- a unit whose models each carry two
         body weapons is undercounted, and a single-model vehicle with "2x Heavy
         bolter" is overcounted -- so the compendium clamps it to a legal size. */
      const fromWargear = unit.wargear.reduce((m, w) => Math.max(m, w.count || 0), 0);
      unit.models = fromProfiles || fromWargear || 1;
      unit.modelsInferred = !fromProfiles && fromWargear > 0;
      R.units.push(unit);
      unit = null; model = null; modelIndent = -1;
    };

    for (; i < lines.length; i++) {
      const raw = lines[i];
      const t = raw.trim();
      if (!t) continue;
      const ind = indentOf(raw);

      const sec = SECTIONS[norm(t)];
      if (sec) { flush(); section = sec; group = null; continue; }
      if (ATTACHED_UNIT_HEAD.test(t)) {
        flush();
        group = { leader: null, members: [] };
        continue;
      }

      const sub = SUB.exec(t);
      if (sub && unit && model) {                   // wargear on the current model
        const c = COUNT.exec(sub[1]);
        model.wargear.push(c ? { n: c[2].trim(), count: +c[1] }
                             : { n: sub[1].trim(), count: 1 });
        continue;
      }

      const bul = BULLET.exec(t);
      if (bul && unit) {
        const body = bul[1].trim();

        const att = ATTACHED_AS.exec(body);
        if (att) {
          const v = norm(att[1]);
          unit.attachedAs = /leader|anf[uü]hrer|l[ií]der|chef/.test(v) ? 'leader'
                          : /support|apoyo|soutien|unterst/.test(v) ? 'support'
                          : 'bodyguard';
          if (group) {
            if (unit.attachedAs === 'bodyguard') group.members.push(unit);
            else group.leader = unit;
            unit.group = group;
          }
          continue;
        }
        const enh = ENHANCEMENTS.exec(body);
        if (enh) {
          const withPts = /^(.*?)\s*\(\+?(\d+)\s*(?:pts|points?|puntos?|punkte)\)\s*$/i.exec(enh[1].trim());
          unit.enhancement = (withPts ? withPts[1] : enh[1]).trim();
          if (withPts) unit.enhancementPoints = +withPts[2];
          continue;
        }
        if (WARLORD.test(body)) { unit.warlord = true; continue; }

        const c = COUNT.exec(body);
        if (c) {
          /* A model profile iff it has bulleted CHILDREN — either a distinct
             sub-bullet glyph, or a deeper-indented bullet in the dialect that
             reuses one glyph throughout. Testing only for the sub-bullet glyph
             (which is what this did) meant no profile was ever recognised in
             that dialect, so a squad of six arrived as one model. */
          const nx = peek(i);
          const isProfile = !!nx && (SUB.test(nx.t) || (BULLET.test(nx.t)
            && (nx.ind > ind || (nx.ind === ind && bareBlock))));
          if (isProfile) {
            model = { name: c[2].trim(), count: +c[1], wargear: [] };
            modelIndent = ind;
            unit.profiles.push(model);
          } else if (model && ind > modelIndent) {
            model.wargear.push({ n: c[2].trim(), count: +c[1] });
          } else {
            model = null; modelIndent = -1;
            unit.wargear.push({ n: c[2].trim(), count: +c[1] });
          }
        } else if (model && ind > modelIndent) {
          model.wargear.push({ n: body, count: 1 });
        } else {
          model = null; modelIndent = -1;
          unit.wargear.push({ n: body, count: 1 });
        }
        continue;
      }

      const head = splitHead(t);
      if (head && head.name) {
        flush();
        unit = {
          name: head.name, points: head.points, role: section === 'Attached' ? null : section,
          section, models: 1, profiles: [], wargear: [],
          attachedAs: null, enhancement: null, warlord: false, group: null
        };
        model = null; modelIndent = -1;
        bareBlock = blockHasBareLines(i + 1);
        continue;
      }
      // anything else inside the body is noise (footers, validation banners)
    }
    flush();

    /* ---- derived ---- */
    R.unitPoints = R.units.reduce((s, u) => s + (u.points || 0), 0);
    R.enhancements = R.units.filter(u => u.enhancement)
      .map(u => ({ name: u.enhancement, unit: u.name }));

    // an attached unit's role comes from its bodyguard, not the section header
    for (const u of R.units) {
      if (u.role) continue;
      u.role = u.attachedAs === 'leader' || u.attachedAs === 'support'
        ? 'Character' : 'Battleline';
    }

    if (!R.units.length) R.warnings.push('no units found');
    if (R.points && R.unitPoints && Math.abs(R.unitPoints - R.points) > R.points * 0.25) {
      R.warnings.push(`unit points sum to ${R.unitPoints} but the list header says ${R.points}`);
    }
    return R;
  }

  /**
   * The detachment name wraps across lines and sits next to a sub-faction, so
   * splitting the text is guesswork. When the real names are available -- from
   * data/compendium/armies.json, or from whatever published the list -- match
   * against those instead and take the longest name that appears.
   */
  function resolveDetachments(R, knownNames) {
    if (!knownNames || !knownNames.length) return R.detachments;
    const hay = ' ' + norm(R.detachmentText || R.detachments.join(' ')) + ' ';
    const hits = knownNames
      .filter(n => hay.includes(norm(n)))
      .sort((a, b) => b.length - a.length);
    const out = [];
    for (const n of hits) {                     // drop names contained in a longer hit
      if (!out.some(o => norm(o).includes(norm(n)))) out.push(n);
    }
    return out.length ? out : R.detachments;
  }

  /** Read either roster format; the shape of the text decides which. */
  /**
   * Some exports carry a WTC header over a BULLETED body — the "+ FACTION
   * KEYWORD:" block, then "ATTACHED UNITS" sections of `Name (140 pts)` lines
   * with • wargear under them, and no `Char7: 1x` labels anywhere. The header
   * makes looksLikeWtc() true, so those lists went to parseWtc(), which found
   * no unit lines it recognised and returned an army of nothing.
   *
   * Neither parser is wrong about its own dialect, so the fix is to use both:
   * keep the WTC header, which parses cleanly and carries the faction,
   * detachment, disposition and total, and take the units from the parser that
   * actually found some.
   */
  function parse(text) {
    if (!looksLikeWtc(text)) return parseBulleted(text);
    const wtc = parseWtc(text);
    if (wtc.units.length) return wtc;
    const bul = parseBulleted(text);
    if (!bul.units.length) return wtc;          // neither dialect: keep the header
    bul.source = 'roster-wtc+bulleted';
    // the header fields the WTC block states outright beat anything inferred
    for (const k of ['faction', 'detachments', 'detachmentText', 'detachmentPoints',
                     'disposition', 'battleSize', 'points', 'title']) {
      if (wtc[k] != null && !(Array.isArray(wtc[k]) && !wtc[k].length)) bul[k] = wtc[k];
    }
    bul.warnings = (bul.warnings || []).concat(
      ['WTC header with a bulleted body: units read from the body.']);
    return bul;
  }

  return { parse, parseBulleted, parseWtc, looksLikeRoster, looksLikeWtc,
           resolveDetachments, SIZES, DISPOSITIONS, SECTIONS };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = ROSTER;
