/* ==========================================================================
   Estimate AI, material estimation & cost computation engine
   Turns a plain-language project description + floor area + budget tier
   (+ optional detailed specifications) into a bill of materials priced
   from the live catalog. Quantities follow common Philippine construction
   rules of thumb (CHB per sqm, tiles per sqm, adhesive coverage, etc.).

   The quantities are deterministic and worked out here, in the browser.
   Estimate AI (Google Gemini, through the Supabase Edge Function
   supabase/functions/estimate-ai) reads the description first: ask() returns
   its plan (template or "custom", scope, sizes, extra catalog items with
   reasons), and generate({..., ai: plan}) builds the list from it. Without a
   plan, generate() falls back to the keyword rules below.
   ========================================================================== */
(function (global) {
  'use strict';
  const { Catalog } = VH;
  const q = x => Math.max(1, Math.ceil(x - 1e-9));
  /* what one unit covers (sqm), from the product's measurements in Products & stock when they are filled in,
     otherwise the rule of thumb given here. So a change on the paint can's label changes every estimate. */
  const covers = (sku, fallback) => { const p = Catalog.bySku(sku); const v = p && VH.Specs ? VH.Specs.base(p.specs, 'coverage') : null; return v || fallback; };
  /* the length of one piece in meters (a purlin, a bar), from its measurements the same way */
  const lengthOf = (sku, fallback) => { const p = Catalog.bySku(sku); const v = p && VH.Specs ? VH.Specs.base(p.specs, 'length') : null; return v ? v / 1000 : fallback; };

  const TYPES = {
    restroom: { title: 'Restroom build', icon: '', areaLabel: 'Floor area', hint: 'A 2m × 1.5m restroom = 3 sqm' },
    bedroom: { title: 'Room construction', icon: '', areaLabel: 'Floor area', hint: 'A 3m × 4m room = 12 sqm' },
    /* a bedroom with its bathroom inside. Only the website has it: Estimate AI picks the bedroom, the restroom or a custom list,
       and generate() turns that into this two-part list */
    ensuite: { title: 'Bedroom with bathroom', icon: '', areaLabel: 'Floor area', hint: 'A 4.5m × 4m bedroom, its bathroom included = 18 sqm' },
    kitchen: { title: 'Kitchen renovation', icon: '', areaLabel: 'Floor area', hint: 'A 2.5m × 3m kitchen = 7.5 sqm' },
    fence: { title: 'Perimeter fence wall', icon: '', areaLabel: 'Wall face area', hint: '20m long × 2m high = 40 sqm of wall' },
    roofing: { title: 'Roof replacement', icon: '', areaLabel: 'Roof area', hint: 'Use the sloped roof surface area' },
    flooring: { title: 'Floor tiling', icon: '', areaLabel: 'Floor area', hint: 'Area of the floor to be tiled' },
    painting: { title: 'Repainting', icon: '', areaLabel: 'Floor area of the room', hint: 'Walls are computed from the floor area' },
    /* small projects: sized in centimeters (length x width x height), not square meters */
    table: { title: 'Wooden table', icon: '', small: true, size: [120, 60, 75], hint: 'A table for 4 is about 120 × 60 cm and 75 cm high' },
    shelf: { title: 'Wooden shelf', icon: '', small: true, size: [80, 30, 150], hint: 'A bookshelf is about 80 cm wide, 30 cm deep, 150 cm high' },
    bench: { title: 'Wooden bench', icon: '', small: true, size: [120, 35, 45], hint: 'A 2-seater bench is about 120 × 35 cm and 45 cm high' },
    cabinet: { title: 'Wooden cabinet', icon: '', small: true, size: [80, 45, 90], hint: 'A base cabinet is about 80 cm wide, 45 cm deep, 90 cm high' },
    woodwork: { title: 'Small woodwork', icon: '', small: true, size: [60, 40, 40], hint: 'Measure the finished piece: length × width × height' }
  };

  const INCLUDE_DEFAULTS = {
    restroom: ['plumbing', 'electrical', 'waterproofing', 'door', 'exhaust'],
    bedroom: ['electrical', 'door', 'ceiling', 'paint'],
    ensuite: ['electrical', 'door', 'ceiling', 'paint', 'plumbing', 'waterproofing', 'exhaust'],
    kitchen: ['plumbing', 'electrical', 'exhaust', 'paint'],
    fence: ['paint'],
    roofing: [],
    flooring: [],
    painting: ['paint'],
    table: ['finish', 'fasteners'], shelf: ['finish', 'fasteners'], bench: ['finish', 'fasteners'], cabinet: ['finish', 'fasteners', 'hardware'], woodwork: ['finish', 'fasteners']
  };
  /* the parts a list starts with: the usual ones for its template, where the description decides on the exhaust fan ("with exhaust
     fan", "no exhaust fan") and, when it doesn't say, the budget does: Economy goes without until the customer ticks it.
     Step 2's ticks come from here too, so the rough price on step 1 and the final list cover the same things */
  const NO_FAN = /\b(?:no|without|w\/o|walang|wala nang|except|no need for|(?:don['’]?t|do not) (?:need|want|include))\s+(?:an?\s+|the\s+|any\s+)?exhaust\b|\bexhaust(?:\s+fans?)?\s+(?:is\s+)?not\b/;
  function defaultScope(type, tier, prompt) {
    const p = (prompt || '').toLowerCase(), fan = /\bexhaust\b/.test(p) ? !NO_FAN.test(p) : tier !== 'eco';
    return (INCLUDE_DEFAULTS[type] || []).filter(k => fan || k !== 'exhaust');
  }
  /* the scope keys each template's list responds to; the page shows only these */
  const SMALL_KEYS = ['finish', 'fasteners', 'tools', 'safety'];
  const SCOPE_KEYS = {
    restroom: ['plumbing', 'electrical', 'waterproofing', 'door', 'exhaust', 'heater'],
    bedroom: ['electrical', 'door', 'ceiling', 'paint'],
    ensuite: ['plumbing', 'electrical', 'waterproofing', 'door', 'ceiling', 'exhaust', 'paint', 'heater'],
    kitchen: ['plumbing', 'electrical', 'exhaust', 'paint', 'heater'],
    fence: ['paint'], roofing: [], flooring: [], painting: [],
    table: SMALL_KEYS, shelf: SMALL_KEYS, bench: SMALL_KEYS, cabinet: SMALL_KEYS.concat('hardware'), woodwork: SMALL_KEYS
  };
  /* words that ask for a small project's optional parts */
  const ASKS = {
    tools: /\b(tools?|drill|saw|jigsaw|hammer|tape measure|kagamitan)\b/, safety: /\b(safety|goggles?|gloves?|masks?)\b/,
    hardware: /\b(hinges?|handles?|knobs?|doors?|pinto|bisagra)\b/, finish: /\b(varnish\w*|finish\w*|paint\w*|stain\w*|barnis|lacquer)\b/,
    fasteners: /\b(screws?|nails?|pako|turnilyo)\b/
  };
  /* scope keys in words, for the notes */
  const KEY_NAMES = { plumbing: 'plumbing', electrical: 'electrical', waterproofing: 'waterproofing', door: 'the door', exhaust: 'the exhaust fan', heater: 'the water heater',
    ceiling: 'the ceiling', paint: 'paint', finish: 'the finish', fasteners: 'screws and nails', hardware: 'hinges and handles', tools: 'tools', safety: 'safety gear' };
  const listOf = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a.join('');
  const num = x => String(Math.round(x * 100) / 100);

  /* what a small project is, from the description. A table or desk comes first ("a desk with a drawer" and
     "a table with a shelf underneath" are tables), and only whole words count ("vegetables" is not a table). */
  function detectSmall(prompt) {
    const p = (prompt || '').toLowerCase();
    if (/\bwork\s?bench(es)?\b|\b(tables?|desks?|mesa|lamesa)\b/.test(p)) return 'table';
    if (/\b(cabinets?|cupboards?|aparador|drawers?|wardrobes?|closets?)\b/.test(p)) return 'cabinet';
    if (/\b(shel(f|ves)|book(shelf|shelves|cases?)|estante|racks?)\b/.test(p)) return 'shelf';
    if (/\b(bench(es)?|upuan|stools?|chairs?|bangko)\b/.test(p)) return 'bench';
    return 'woodwork';
  }

  /* A bedroom with its own bathroom: the bedroom is the job and the bathroom is part of it ("master bedroom with a personal
     bathroom inside", "a room with its own CR", "kwarto na may sariling banyo", "renovate the bedroom and bathroom").
     A bathroom built for, in or beside a bedroom is a bathroom on its own. */
  const BED = "\\bmaster(?:'?s)?\\s+bed\\s?rooms?\\b|\\bbed\\s?rooms?\\b|\\bkwarto\\b|\\bsilid\\b|\\b(?:a|the|my|our|new|one)\\s+room\\b";
  const BATH = '\\bbath\\s?rooms?\\b|\\brest\\s?rooms?\\b|\\btoilets?\\b|\\bt\\s?&\\s?b\\b|\\bt and b\\b|\\bcr\\b|\\bcomfort rooms?\\b|\\bbanyo\\b|\\ben-?suite\\b';
  const BED_RE = new RegExp(BED), BATH_RE = new RegExp(BATH);
  const GAP = n => '(?:[^.;]|\\.(?=\\d)){0,' + n + '}?'; // up to n characters in the same sentence (a decimal point, as in 1.5 m, is no sentence end)
  const ENSUITE = [
    new RegExp('(?:' + BED + ')' + GAP(40) + '\\b(?:with|has|having|including|plus|may)\\b' + GAP(30) + '(?:' + BATH + ')'),
    new RegExp('(?:' + BED + ')' + GAP(40) + '\\b(?:own|private|personal|attached|sariling)\\b' + GAP(15) + '(?:' + BATH + ')'),
    new RegExp('(?:' + BED + ')\\s+(?:an?\\s+)?en-?suite\\b')
  ];
  /* both rooms named as one job, when the description builds or renovates them */
  const BOTH = [new RegExp('(?:' + BED + ')\\s*(?:\\band\\b|&|\\bplus\\b)\\s*(?:its\\s+|the\\s+|a\\s+|an\\s+)?(?:own\\s+)?(?:' + BATH + ')'),
    new RegExp('(?:' + BATH + ')\\s*(?:\\band\\b|&)\\s*(?:the\\s+|a\\s+)?(?:' + BED + ')')];
  function isEnsuite(p, whole) {
    if (!BED_RE.test(p) || !BATH_RE.test(p)) return false;
    return ENSUITE.some(r => r.test(p)) || (!!whole && BOTH.some(r => r.test(p)));
  }
  /* the bathroom's own size in such a description: "a 2 x 1.5 m CR", "bathroom of 3 sqm". Not the room's: "4 x 4 m bedroom with a bathroom" */
  const SIZE = '(\\d+(?:\\.\\d+)?)\\s*(?:m|meters?|metres?)?\\s*(?:x|×|by)\\s*(\\d+(?:\\.\\d+)?)(?:\\s*(?:m|meters?|metres?)\\b)?|(\\d+(?:\\.\\d+)?)\\s*(?:sqm|sq\\.?\\s?m|square (?:meters?|metres?)|m2|m²)';
  const BATH_BEFORE = new RegExp('(?:' + SIZE + ')\\s+(?:(?!bed|room|with|and|plus|has|may\\b|na\\b)[a-z-]+\\s+){0,2}?(?:' + BATH + ')');
  const BATH_AFTER = new RegExp('(?:' + BATH + ')\\s*(?:(?:is|of|measuring|about|around|approx\\.?|:|,)\\s*){0,2}(?:' + SIZE + ')');
  /* a size after the bathroom with a word tying it to the bathroom ("bathroom of 3 sqm", "CR measuring 2 x 1.5 m").
     Without one ("kwarto na may sariling banyo, 4 x 4.5 m", "bedroom with T&B 18 sqm") a size is the bathroom's
     only when the description gives another size for the room, or it's too small for both rooms ("bedroom with T&B 2x2") */
  const BATH_AFTER_TIED = new RegExp('(?:' + BATH + ')\\s*,?\\s*(?:(?:is|of|measuring|about|around|approx\\.?|:)\\s*){1,2}(?:' + SIZE + ')');
  function bathMatch(p) {
    const m = p.match(BATH_BEFORE) || p.match(BATH_AFTER_TIED); if (m) return m;
    const w = p.match(BATH_AFTER); if (!w) return null;
    return (w[3] ? +w[3] : w[1] * w[2]) < 7 || areaOf(p.replace(w[0], ' ')) != null ? w : null;
  }
  /* its share of the floor area: the size the description gives, or a typical 3 sqm (2 × 1.5 m), less in a small room */
  function bathOf(p, A) {
    const m = bathMatch(p), s = !m ? 0 : m[3] ? +m[3] : m[1] * m[2];
    return s >= 1 && s <= A * 0.6 ? { sqm: s, given: true } : { sqm: Math.round(Math.min(3, A * 0.3) * 10) / 10, given: false };
  }

  /* strict: null instead of the room template when nothing points to a template (only the room, or no keyword),
     so the page doesn't price a whole room for, say, a pathway while Estimate AI is unavailable */
  function detectType(prompt, spec, strict) {
    spec = spec || {};
    const room = (spec.roomType || '').toLowerCase();
    const ctype = (spec.constructionType || '').toLowerCase();
    if (ctype.includes('fence')) return 'fence';
    if (ctype.includes('roof')) return 'roofing';
    if (ctype.includes('flooring')) return 'flooring';
    const p = (prompt || '').toLowerCase();
    const whole = /\b(build|construct\w*|renovat\w*|remodel\w*|whole|entire|extension|addition)\b|\bnew\s+(\w+\s+)?(bath|rest|kitchen|room|bedroom|cr\b|comfort)|\badd(ing)?\s+an?\s+(new\s+)?(\w+\s+)?(bed ?room|room|bath ?room|rest ?room|kitchen|cr)\b/.test(p);
    /* painting or tiling a room ("paint the bathroom walls", "tile the bedroom floor") is that job, not the room's whole list;
       paint on a fence or a roof is a custom job */
    if (!whole && /\b(re)?paint\w*|\bpintura\b/.test(p)) return strict && /fence|bakod|gate|roof|bubong|gutter/.test(p) ? null : 'painting';
    if (!whole && /\bre-?til|\btil(e|ing)\s+(the\s+|our\s+|my\s+|a\s+)?(\w+\s+){0,2}floors?\b/.test(p)) return 'flooring';
    /* a job on part of a room ("replace the kitchen sink", "add 3 lights", "palitan ang lababo", "a water line") isn't the whole room's list;
       "add a bathroom" still is */
    const part = strict && !whole && (/repair/.test(ctype) || /\b(replace|fix|repair|install|change|move|leak\w*|clog\w*|unclog|palit\w*|ayos\w*|ayus\w*|kabit\w*|ikabit|tagas\w*|sira\w*)\b|\badd\b|\b(water|drain|supply|sewer)\s+(line|pipe)s?\b/.test(p));
    /* mending a fence or a roof (a leak, a broken part) is a custom job; replacing it is the template */
    const mend = strict && !whole && /\b(fix|repair|patch|leak\w*|ayos\w*|ayus\w*|tagas\w*|sira\w*)\b/.test(p) && !/\b(replace|palit\w*|change|new)\b/.test(p);
    if (/with (its own )?bath|own bath/.test(room) || (!/restroom|kitchen/.test(room) && isEnsuite(p, whole))) return part ? null : 'ensuite';
    if (room.includes('restroom') || /restroom|bathroom|toilet|\bcr\b|comfort room|banyo|shower|lavatory|\bt\s?&\s?b\b|\bt and b\b/.test(p)) return part ? null : 'restroom';
    if (room.includes('kitchen') || /kitchen|kusina|sink|lababo/.test(p)) return part ? null : 'kitchen';
    if (/fence|perimeter|bakod|boundary/.test(p)) return mend ? null : 'fence';
    if (/roof|bubong|gutter|yero/.test(p)) return mend ? null : 'roofing';
    /* building a room comes before its paint and floor: "a new bedroom with painted walls" is a room */
    if (/addition|extension/.test(ctype) || /\b(extension|addition)\b|\badd(ing)? an? (new )?(\w+ )?(bed)?room\b|\bnew\s+(\w+\s+)?(bed)?room\b|\b(build|construct)\w*\b[^.,]{0,25}\b((bed)?room|kwarto)\b/.test(p)) return 'bedroom';
    if (/paint|pintura/.test(p)) return 'painting';
    if (/floor|tiling|\btile/.test(p)) return 'flooring';
    if (!strict) return 'bedroom';
    return /\b(renovat|remodel)\w*/.test(p) && /bed|living|room|kwarto/.test(room + ' ' + p) ? 'bedroom' : null;
  }

  /* Pull the sizes of a small project out of the prompt, in cm: "180 x 90 cm, 75 cm high", "80 cm wide, 30 cm deep",
     and how many: "2 garden benches", "make 3 stools", "x2", "4 pcs". 0 for anything the prompt doesn't give. */
  function dimsFromPrompt(prompt) {
    const p = (prompt || '').toLowerCase().replace(/(\d),(\d)/g, '$1.$2');
    const U = '(cm|mm|m|meters?|metres?|in|inch(?:es)?|ft|feet|foot)?', N = '(\\d+(?:\\.\\d+)?)';
    const anyUnit = (p.match(/\d\s*(cm|mm|meters?|metres?|m|inch(?:es)?|in|ft|feet|foot)\b/) || [])[1];
    const cm = (v, u) => {
      u = u || anyUnit || (+v <= 3 ? 'm' : 'cm');
      const f = /^mm/.test(u) ? 0.1 : /^(m|meter|metre)/.test(u) ? 100 : /^in/.test(u) ? 2.54 : /^(ft|feet|foot)/.test(u) ? 30.48 : 1;
      return Math.round(+v * f * 10) / 10;
    };
    const d = { l: 0, w: 0, h: 0, pieces: 0 };
    const X = '\\s*' + U + '\\s*(?:x|×|by)\\s*';
    let m = p.match(new RegExp(N + X + N + X + N + '\\s*' + U + '\\b'));
    if (m) { d.l = cm(m[1], m[2] || m[4] || m[6]); d.w = cm(m[3], m[4] || m[6]); d.h = cm(m[5], m[6]); }
    else if ((m = p.match(new RegExp(N + X + N + '\\s*' + U + '\\b')))) { d.l = cm(m[1], m[2] || m[4]); d.w = cm(m[3], m[4]); }
    /* "100 cm long", "length of 100 cm"; wide is the length when nothing is called long ("80 cm wide, 30 cm deep") */
    const named = {};
    const re = new RegExp(N + '\\s*' + U + '\\s*(long|length|wide|width|deep|depth|high|height|tall)\\b|\\b(long|length|wide|width|deep|depth|high|height|tall)\\s*(?:of|is|:|=)?\\s*' + N + '\\s*' + U + '\\b', 'g');
    for (const r of p.matchAll(re)) {
      const word = r[3] || r[4], v = cm(r[1] || r[5], r[2] || r[6]);
      const k = /^lo|^le/.test(word) ? 'long' : /^wi/.test(word) ? 'wide' : /^de/.test(word) ? 'deep' : 'high';
      if (!named[k]) named[k] = v;
    }
    if (named.long) d.l = named.long;
    if (named.wide) { if (named.long || (d.l && !d.w)) d.w = named.wide; else if (!d.l) d.l = named.wide; }
    if (named.deep) d.w = named.deep;
    if (named.high) d.h = named.high;
    const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, dalawang: 2, tatlong: 3, apat: 4, limang: 5 };
    m = p.match(/(?:^|\b(?:make|build|need|want|order|construct|create|gawa|gumawa ng)\s+)(\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|dalawang|tatlong|apat|limang)(?!\s*(?:cm|mm|m|meters?|metres?|in|inch\w*|ft|feet|foot|by|x)\b)\s+(?:[a-z-]+\s+){0,2}?[a-z-]+(?:s|es)\b/)
      || p.match(/[a-z)]\s*[x×]\s?(\d+)\b(?!\s*(?:cm|mm|m\b|in\b|ft|[x×.]|by))|\b(\d+)\s*(?:pcs|pieces|units|sets)\b/);
    if (m) { const v = m[1] || m[2]; d.pieces = Math.min(500, WORDS[v] || parseInt(v, 10) || 0); }
    return d;
  }

  /* Pull an explicit area out of the prompt, e.g. "3 sqm", "2m x 1.5m", "2.5 meters by 2 meters" */
  function areaFromPrompt(prompt) {
    let p = (prompt || '').toLowerCase();
    /* a bedroom with its bathroom: the bathroom's own size ("with a 2 x 1.5 m CR") is not the floor area */
    if (isEnsuite(p, true)) { const m = bathMatch(p); if (m) p = p.replace(m[0], ' '); }
    return areaOf(p);
  }
  function areaOf(p) {
    const M = '(?:m|meters?|metres?|mtrs?)';
    let m = p.match(/(\d+(?:\.\d+)?)\s*(?:sqm|sq\.?\s?m|square (?:meters?|metres?)|m2|m²)/);
    if (m) return parseFloat(m[1]);
    m = p.match(new RegExp('(\\d+(?:\\.\\d+)?)\\s*' + M + '?\\s*(?:x|×|by)\\s*(\\d+(?:\\.\\d+)?)\\s*' + M + '\\b'));
    if (m) return parseFloat(m[1]) * parseFloat(m[2]);
    /* no unit, but the room says it: "a 3x4 bedroom", "2 by 2 bathroom" (not "2x4 lumber") */
    m = p.match(/(\d+(?:\.\d+)?)\s*(?:x|×|by)\s*(\d+(?:\.\d+)?)\s+(?:(?:bed|living |dining )?rooms?|bathrooms?|restrooms?|kitchens?|cr\b|comfort room|house|garage|carport|area|floor|space|kwarto|banyo|kusina)/);
    if (m) return parseFloat(m[1]) * parseFloat(m[2]);
    /* or the room comes first: "bedroom 3x4", "T&B renovation 2 by 2" (not "room for 2x4 lumber") */
    m = p.match(/(?:(?:bed|living |dining )?rooms?|bathrooms?|restrooms?|kitchens?|\bcr\b|comfort room|garage|carport|kwarto|banyo|kusina|\bt\s?&\s?b\b)(?:\s+[a-z-]+){0,2}?\s+(\d+(?:\.\d+)?)\s*(?:x|×|by)\s*(\d+(?:\.\d+)?)(?![\d.]|\s*(?:cm|mm|in\b|inch|ft\b|feet|foot|lumber|wood|kahoy|plywood))/);
    if (m) return parseFloat(m[1]) * parseFloat(m[2]);
    /* "25 meters long and 2 meters high", "3 m wide and 4 m long" */
    const side = {};
    for (const r of p.matchAll(new RegExp('(\\d+(?:\\.\\d+)?)\\s*' + M + '\\s*(long|length|wide|width|high|height|tall)\\b', 'g'))) {
      const k = /^l/.test(r[2]) ? 'l' : /^w/.test(r[2]) ? 'w' : 'h';
      if (!side[k]) side[k] = parseFloat(r[1]);
    }
    if (side.l && (side.h || side.w)) return side.l * (side.h || side.w);
    return null;
  }

  /* Labor, priced by trade like a contractor's labor-only (pakyaw) quote, at the middle of the 2026 Metro Manila rates
     contractors publish (AEDO Construction, RenovationCalc PH). Each category of a template says what work it takes, by area;
     electrical points, plumbing fixtures and doors are counted from the list itself, so a line set to 0 takes its labor with it. */
  const LABOR = {
    block: { rate: 300, unit: ['sqm', 'sqm'], label: 'Laying blocks' },        // ₱200–400 per sqm of wall
    plaster: { rate: 195, unit: ['sqm', 'sqm'], label: 'Plastering' },         // ₱90–300 per sqm, each face
    screed: { rate: 100, unit: ['sqm', 'sqm'], label: 'Floor screed' },        // 5 cm at ₱1,500–2,500 per cu.m
    patch: { rate: 20, unit: ['sqm', 'sqm'], label: 'Patching walls' },
    tile: { rate: 475, unit: ['sqm', 'sqm'], label: 'Tiling' },                // ₱350–600 per sqm, waterproofing included
    paint: { rate: 185, unit: ['sqm', 'sqm'], label: 'Painting' },             // ₱120–250 per sqm, 2–3 coats
    ceiling: { rate: 150, unit: ['sqm', 'sqm'], label: 'Ceiling boards' },     // a carpenter and helper do 10–15 sqm a day
    roof: { rate: 275, unit: ['sqm', 'sqm'], label: 'Roofing' },               // ₱200–350 per sqm
    concrete: { rate: 2000, unit: ['cu.m', 'cu.m'], label: 'Posts & footings' }, // ₱1,500–2,500 per cu.m
    point: { rate: 400, unit: ['point', 'points'], label: 'Electrical points' }, // an electrician and helper do about 4 a day
    fixture: { rate: 1700, unit: ['fixture', 'fixtures'], label: 'Plumbing fixtures' }, // about a day of plumber and helper each
    door: { rate: 1200, unit: ['door', 'doors'], label: 'Installing doors' }
  };
  /* the work a product on the list brings: an outlet, switch, light or exhaust fan is a point; a floor drain is half a fixture */
  const COUNTED = { 'EL-004': ['point', 1], 'EL-005': ['point', 1], 'EL-006': ['point', 1], 'EL-007': ['point', 1], 'EL-009': ['point', 1],
    'PL-007': ['fixture', 1], 'PL-008': ['fixture', 1], 'PL-009': ['fixture', 1], 'PL-010': ['fixture', 1], 'PL-011': ['fixture', 0.5], 'PL-012': ['fixture', 1],
    'DH-001': ['door', 1], 'DH-002': ['door', 1] };
  const NO_LABOR = /^(HT|PT|SF)-/; // tools and safety gear
  /* items Estimate AI adds (and custom lists) have no trade rate: their labor is about half their price, a third of their installed cost */
  const OTHER_SHARE = 0.5;
  /* { labor, parts: [{ label, detail, cost }] } for a list's categories. upper: the work is above the ground floor (25% more) */
  function laborOf(categories, upper) {
    const by = {}, add = (k, qty) => { if (qty > 0) by[k] = (by[k] || 0) + qty; };
    let other = 0;
    (categories || []).forEach(c => {
      const items = c.items || [];
      if (!items.some(i => i.qty > 0)) return; // all of it set to 0: no work
      items.forEach(i => {
        const k = COUNTED[i.sku];
        if (k) add(k[0], i.qty * k[1]);
        else if (!c.work && !NO_LABOR.test(i.sku)) other += (i.price || 0) * i.qty;
      });
      (c.work || []).forEach(([k, qty]) => add(k, qty));
    });
    const parts = Object.keys(LABOR).filter(k => by[k]).map(k => {
      const t = LABOR[k], qty = Math.round(by[k] * 10) / 10;
      return { label: t.label, detail: num(qty) + ' ' + t.unit[qty === 1 ? 0 : 1] + ' × ₱' + t.rate.toLocaleString('en-PH'), cost: Math.round(qty * t.rate) };
    });
    if (other > 0) parts.push({ label: 'Installing the added items', detail: 'about half their price', cost: Math.round(other * OTHER_SHARE) });
    const base = parts.reduce((a, x) => a + x.cost, 0);
    if (upper && base) parts.push({ label: 'Above the ground floor', detail: '25% more, to carry materials up', cost: Math.round(base * 0.25) });
    return { labor: parts.reduce((a, x) => a + x.cost, 0), parts };
  }

  function build(type, A, tier, inc, spec) {
    spec = spec || {};
    const side = Math.sqrt(A), perim = 4 * side;
    const has = k => inc.includes(k);
    const prem = tier === 'pre', eco = tier === 'eco';
    const fx = (spec.fixtureGrade || '').toLowerCase();
    const tf = (spec.tileFloor || '').toLowerCase();
    /* porcelain 60x60 on Premium, but a restroom keeps the anti-slip ceramic unless the customer asks for porcelain */
    const floorTile = tf.includes('porcelain') || tf.includes('stone') ? 'TL-003' : tf.includes('ceramic') ? 'TL-001' : (prem && type !== 'restroom' ? 'TL-003' : 'TL-001');
    const floorTileQty = sku => q(A / covers(sku, sku === 'TL-003' ? 0.36 : 0.09) * 1.1);
    const toilet = fx.includes('economy') ? 'PL-007' : fx.includes('premium') ? 'PL-008' : (eco ? 'PL-007' : 'PL-008');
    const light = eco ? 'EL-006' : 'EL-007';
    const oldWalls = !!spec.existingWalls; // a renovation or repair: the room's walls stay
    const C = [];
    /* work: the labor this part takes, [[trade, qty], ...] (see LABOR). Points, fixtures and doors are counted from the items */
    const cat = (id, label, items, work) => { if (items.length) C.push({ id, label, items, work: work || [] }); };
    const L = (sku, qty, note) => ({ sku, qty, note: note || '' });
    const lights = n => light === 'EL-006' ? [L(light, n), L('EL-012', n, 'A holder for each bulb')] : [L(light, n)];
    /* new 4" CHB walls, laid and plastered on both faces: about 0.9 bag of cement and 0.075 cu.m of sand per sqm.
       Walls that stay only need cement and sand for the floor screed and some patching. */
    const masonry = (wall, screed, sand) => oldWalls
      ? cat('masonry', 'Floor preparation', [L('MA-001', q(A * screed + wall * 0.05), 'Floor screed and patching'), L('MA-004', q(A * sand + wall * 0.005))], [['screed', A], ['patch', wall]])
      : cat('masonry', 'Masonry & structure', [L('MA-002', q(wall / covers('MA-002', 0.08) * 1.05), '12.5 blocks per sqm + 5%'), L('MA-001', q(wall * 0.9 + A * screed), 'Laying, plaster on both faces & floor screed'),
        L('MA-004', q(wall * 0.075 + A * sand)), L('MA-006', q(wall * 0.55), 'Vertical & horizontal bars'), L('MA-008', q(wall / 30))], [['block', wall], ['plaster', wall * 2], ['screed', A]]);

    if (type === 'restroom') {
      const wall = Math.max(0, perim * 2.4 - 1.4);
      if (has('plumbing')) cat('plumbing', 'Plumbing & fixtures', [
        L(toilet, 1, 'Close-coupled set with fittings'), L('PL-009', 1), L('PL-010', 1),
        L('PL-001', q(2 + A * 0.8), 'Water supply lines'), L('PL-002', q(1 + A * 0.25), 'Toilet & floor drain line'),
        L('PL-004', 1), L('PL-006', 1, 'Main shut-off'), L('PL-015', 2, 'Shut-off at the toilet and the lavatory'), L('PL-017', 2, 'Supply hoses for the toilet and the lavatory'),
        L('PL-011', 1), L('PL-014', 2)]);
      const tiles = [L(floorTile, floorTileQty(floorTile), 'Includes 10% cutting allowance'), L('TL-002', q(wall / covers('TL-002', 0.06) * 1.1), 'Full-height wall tiles'),
        L('TL-004', q((A + wall) / covers('TL-004', 4.5))), L('TL-005', q((A + wall) / covers('TL-005', 7)))];
      if (has('waterproofing')) tiles.push(L('MA-009', q((A + perim * 0.3) * 2 / covers('MA-009', 3)), '2 coats on the floor and 30 cm up the walls'));
      cat('tiles', 'Tiles & waterproofing', tiles, [['tile', A + wall]]);
      if (has('electrical')) {
        /* two wires in every run: 2.0 mm² for the light and fan, 3.5 mm² for the outlet */
        const e = [L('EL-002', q(10 + A * 3), 'Lighting circuit'), L('EL-003', q(8 + A * 2), 'Outlet circuit'), L('EL-004', 1, 'GFCI-ready location near lavatory'), L('EL-005', 1), ...lights(1), L('EL-008', q(2 + A * 0.8))];
        if (has('exhaust')) e.push(L('EL-009', 1));
        cat('electrical', 'Electrical', e);
      } else if (has('exhaust')) cat('exhaust', 'Exhaust fan', [L('EL-009', 1, 'Wired to an existing circuit')]);
      masonry(spec.partition ? wall / 2 : wall, 0.4, 0.05); // a bathroom inside a bedroom builds only its two inner walls
      if (has('door')) cat('door', 'Door & hardware', [L('DH-001', 1, 'Water-resistant'), L('DH-003', 1)]);
    }

    else if (type === 'bedroom') {
      const wall = Math.max(0, (spec.outerA ? 4 * Math.sqrt(spec.outerA) : perim) * 2.7 - 1.7 - 1.2); // less a door and a window; with its bathroom inside, the whole room's walls
      masonry(wall, 0.35, 0.04);
      cat('flooring', 'Flooring', [L(floorTile, floorTileQty(floorTile)), L('TL-004', q(A / covers('TL-004', 4.5))), L('TL-005', q(A / covers('TL-005', 7)))], [['tile', A]]);
      if (has('ceiling')) cat('ceiling', 'Ceiling', [L('LW-003', q(A / covers('LW-003', 2.97) * 1.1), '4×8 board = 2.97 sqm'), L('LW-004', q(A * 1.1)), L('HW-TM1', q(A * 12), '1-inch screws into the metal furring')], [['ceiling', A]]);
      if (has('electrical')) cat('electrical', 'Electrical', [L('EL-002', q(15 + A * 2.5), 'Lighting circuit'), L('EL-003', q(20 + A * 2.5), 'Outlet circuit'),
        L('EL-004', q(A / 6) + 1), L('EL-005', A > 14 ? 2 : 1), ...lights(eco ? q(A / 9) : q(A / 4)), L('EL-001', 1), L('EL-008', q(3 + A * 0.6))]);
      if (has('paint')) {
        /* new walls are skimmed and painted on both faces, walls that stay on the inside; the ceiling too when it's on the list */
        const faces = oldWalls ? wall : wall * 2, area = faces + (has('ceiling') ? A : 0);
        cat('finish', 'Walls & paint', [L('PA-005', q((oldWalls ? wall * 0.5 : faces) / covers('PA-005', 18)), oldWalls ? 'Patch & smoothen' : 'Both faces of new walls'),
          L('PA-004', q(area / covers('PA-004', 30))), L('PA-001', q(area * 2 / covers('PA-001', 35)), has('ceiling') ? '2 coats, walls and ceiling' : '2 coats'), L('HT-006', q(area / 60))], [['paint', area]]);
      }
      if (has('door')) cat('door', 'Door & hardware', [L('DH-002', 1), L('MD-010', 3, 'Jamb: two sides and the head'), L('DH-003', 1), L('DH-004', 2)]);
    }

    else if (type === 'kitchen') {
      const back = perim * 0.5 * 0.6;
      const wall = perim * 2.7;
      if (has('plumbing')) cat('plumbing', 'Plumbing & fixtures', [L('PL-012', 1), L('PL-013', 1), L('PL-001', q(2 + A * 0.1), 'Water supply line'), L('PL-004', 1), L('PL-006', 1, 'Main shut-off'),
        L('PL-015', 1, 'Shut-off under the sink'), L('PL-017', 1, 'Faucet supply hose'), L('PL-014', 2)]);
      cat('tiles', 'Tiles', [L(floorTile, floorTileQty(floorTile)), L('TL-002', q(back / covers('TL-002', 0.06) * 1.1), 'Backsplash along counters'), L('TL-004', q((A + back) / covers('TL-004', 4.5))), L('TL-005', q((A + back) / covers('TL-005', 7)))], [['tile', A + back]]);
      if (has('electrical')) {
        const e = [L('EL-003', q(15 + A * 2), 'Appliance circuit'), L('EL-002', q(10 + A * 1.5)), L('EL-004', q(A / 3) + 1, 'Counter-top outlets'), L('EL-005', 1), L('EL-007', q(A / 4)), L('EL-001', 2, 'Separate appliance breaker'), L('EL-008', q(3 + A * 0.6))];
        if (has('exhaust')) e.push(L('EL-009', 1));
        cat('electrical', 'Electrical', e);
      } else if (has('exhaust')) cat('exhaust', 'Exhaust fan', [L('EL-009', 1, 'Wired to an existing circuit')]);
      if (has('paint')) cat('finish', 'Walls & paint', [L('PA-004', q(wall * 0.6 / covers('PA-004', 30))), L('PA-001', q(wall * 0.6 * 2 / covers('PA-001', 35))), L('HT-006', 1)], [['paint', wall * 0.6]]);
    }

    else if (type === 'fence') {
      /* 6" CHB laid and plastered on both faces (about 1.4 bags of cement and 0.12 cu.m of sand per sqm: its cores take twice a 4" wall's mortar),
         plus 20×20 cm posts every 3 m and their footings: about 0.04 cu.m of class A concrete per sqm of fence (9 bags, 0.5 cu.m sand, 1 cu.m gravel per cu.m) */
      cat('masonry', 'Masonry & footing', [L('MA-003', q(A / covers('MA-003', 0.08) * 1.05), '6" CHB, 12.5 per sqm + 5%'), L('MA-001', q(A * 1.75), 'Laying, plaster, posts & footings'), L('MA-004', q(A * 0.14)), L('MA-005', q(A * 0.05), 'Posts & footings')],
        [['block', A], ['plaster', A * 2], ['concrete', A * 0.04]]);
      cat('steel', 'Reinforcement', [L('MA-006', q(A * 0.9), 'Wall bars @ 60cm + post ties'), L('MA-007', q(A * 0.55), 'Post bars & footing mats'), L('MA-008', q(A * 0.1))]);
      if (has('paint')) cat('finish', 'Finishing', [L('PA-004', q(A * 2 / covers('PA-004', 30))), L('PA-002', q(A * 2 * 2 / covers('PA-002', 30)), 'Both faces, 2 coats'), L('HT-006', 1)], [['paint', A * 2]]);
      cat('tools', 'Tools & safety', [L('HT-005', 2), L('SF-002', 2)]);
    }

    else if (type === 'roofing') {
      /* GI corrugated on Economy, long-span otherwise, unless the customer asked for one */
      const rs = (spec.roofSheet || '').toLowerCase(), longspan = rs.includes('long') ? true : rs.includes('gi') ? false : !eco;
      const sheet = longspan ? L('RF-002', q(A * 1.1), 'Linear meters at ~1m effective width') : L('RF-001', q(A / covers('RF-001', 1.6) * 1.1), 'Effective cover per sheet, plus 10% for end laps and cuts');
      cat('roofing', 'Roofing', [sheet, L('RF-004', q(A / 0.6 / lengthOf('RF-004', 6) * 1.1), 'Purlins @ 60cm, plus 10%'), L('RF-003', q(A * 7 / 100)), L('RF-005', q(A / 15))], [['roof', A]]);
      cat('tools', 'Safety', [L('SF-002', 2), L('SF-001', 2)]);
    }

    else if (type === 'flooring') {
      cat('flooring', 'Flooring', [L(floorTile, floorTileQty(floorTile)), L('TL-004', q(A / covers('TL-004', 4.5))), L('TL-005', q(A / covers('TL-005', 7)))], [['tile', A]]);
      cat('masonry', 'Floor preparation', [L('MA-001', q(A * 0.15), 'Leveling screed'), L('MA-004', q(A * 0.02))], [['screed', A]]);
    }

    else if (TYPES[type].small) {
      /* sizes in meters; pieces = how many to build */
      const d = spec.dims || {}, n = Math.max(1, Math.round(d.pieces || 1));
      const Lm = (d.l || TYPES[type].size[0]) / 100, Wm = (d.w || TYPES[type].size[1]) / 100, Hm = (d.h || TYPES[type].size[2]) / 100;
      const SHEET = 2.97, STICK = 2.44;              // 4x8 plywood sheet (sqm), 8ft lumber (m)
      let board = 0, back = 0, frame = 0, screws = 0, doors = 0;
      if (type === 'table' || type === 'bench') { board = Lm * Wm; frame = 4 * Hm + 2 * (Lm + Wm); screws = 16 + Math.ceil(2 * (Lm + Wm) / 0.25); } // the legs, then the top every 25 cm
      else if (type === 'shelf') { const levels = Math.max(2, Math.round(Hm / 0.35) + 1); board = 2 * Wm * Hm + levels * Lm * Wm; back = Lm * Hm; screws = levels * 6 + 4; } // 3 screws at each end of a board
      else if (type === 'cabinet') { board = 2 * Wm * Hm + 3 * Lm * Wm + Lm * Hm; back = Lm * Hm; frame = 2 * (Lm + Wm); screws = 40; doors = Lm > 0.6 ? 2 : 1; } // sides, top, bottom, a shelf, doors
      else { board = Lm * Wm + 2 * (Lm + Wm) * Hm; frame = 2 * (Lm + Wm); screws = 16; }
      /* 15% for cuts. Tops are whole pieces: small ones share a 4x8 sheet (244 × 122 cm), a longer one takes two */
      const fit = (a, b) => Math.floor(2.44 / a + 1e-9) * Math.floor(1.22 / b + 1e-9), per = Math.max(fit(Lm, Wm), fit(Wm, Lm));
      const tops = type !== 'table' && type !== 'bench' ? 0 : per ? Math.ceil(n / per) : n * Math.ceil(Lm / 2.44 - 1e-9) * Math.ceil(Wm / 1.22 - 1e-9);
      const sheets = Math.max(q(board * n * 1.15 / SHEET), tops);
      const sticks = frame ? q(frame * n * 1.1 / STICK) : 0;
      const wood = [L('LW-001', sheets, 'Covers ' + (board * n).toFixed(2) + ' sqm of board plus 15% for cuts')];
      if (back) wood.push(L('LW-O14', q(back * n * 1.1 / covers('LW-O14', SHEET)), '1/4" back panel'));
      if (sticks) wood.push(L('LW-002', sticks, (type === 'cabinet' ? 'Base frame, ' : 'Legs and frame, ') + (frame * n).toFixed(1) + ' m of 2×4 plus 10%'));
      cat('wood', 'Wood', wood);
      if (has('fasteners')) cat('fasteners', 'Screws and nails', [L('HW-003', q(screws * n * 1.1), '10% spare'), L('HW-005', 1, back ? 'For the back panel and light joints' : 'For light joints')]);
      if (has('hardware') && doors) cat('hardware', 'Hinges and handles', [L('DH-017', q(doors * n * (Hm > 1.2 ? 1.5 : 1)), Hm > 1.2 ? 'Three 3" hinges per tall door' : 'One pair of 3" hinges per door'), L('DH-019', doors * n, 'One per door')]);
      if (has('finish')) { const surf = board * 2 * n + frame * 0.3 * n; cat('finish', 'Finish', [L('PA-003', q(surf * 2 / covers('PA-003', 10)), '2 coats, about 10 sqm per liter'), L('HT-006', 1, 'For the flat faces; a small brush for the edges')]); }
      if (has('tools')) cat('tools', 'Tools', [L('HT-003', 1), L('PT-003', 1, 'For curved and straight cuts'), L('PT-002', 1, 'Pilot holes and driving screws'), L('HT-001', 1)]);
      if (has('safety')) cat('safety', 'Safety', [L('SF-003', 1), L('SF-002', 1)]);
    }

    else if (type === 'painting') {
      const wall = perim * 2.7;
      cat('finish', 'Paint & preparation', [L('PA-005', q(wall * 0.5 / covers('PA-005', 18)), 'Patching about half the wall area'), L('PA-004', q(wall / covers('PA-004', 30))), L('PA-001', q(wall * 2 / covers('PA-001', 35)), '2 coats'), L('HT-006', q(1 + wall / 80))], [['paint', wall]]);
    }

    return C;
  }

  /* a bedroom with its bathroom inside: the bedroom's list for the rest of the floor, with the walls around the whole room,
     then the bathroom's list for its own floor, with new blocks only for its two inner walls (the other two are the room's) */
  function ensuite(A, bath, tier, inc, spec) {
    const part = (t, a, name, extra) => build(t, a, tier, inc.filter(k => SCOPE_KEYS[t].includes(k)), Object.assign({}, spec, extra))
      .map(c => ({ id: t + '-' + c.id, label: name + ': ' + c.label, items: c.items, work: c.work }));
    return part('bedroom', A - bath, 'Bedroom', { outerA: A }).concat(part('restroom', bath, 'Bathroom', { partition: true }));
  }

  /* Products a template chooses between: the customer's form comes first, then what Estimate AI or the description says,
     then the budget. One Estimate AI lists as an extra is that choice, never a second line. */
  const TILED = ['restroom', 'bedroom', 'kitchen', 'flooring', 'ensuite'];
  const CHOICES = {
    tileFloor: { types: TILED, skus: { 'TL-001': 'ceramic', 'TL-003': 'porcelain' }, ai: 'floorTile',
      text: p => /porcelain|60\s*(cm\s*)?[x×]\s*60/.test(p) ? 'porcelain' : /ceramic|30\s*(cm\s*)?[x×]\s*30|anti-?slip/.test(p) ? 'ceramic' : '',
      base: (type, tier) => tier === 'pre' && type !== 'restroom' ? 'porcelain' : 'ceramic',
      note: v => (v === 'porcelain' ? 'Porcelain 60×60' : 'Ceramic 30×30') + ' floor tiles, as your description asks. To use another tile, change Floor tile in step 2.' },
    roofSheet: { types: ['roofing'], skus: { 'RF-001': 'gi', 'RF-002': 'longspan' }, ai: 'roofSheet',
      text: p => /long[\s-]?span/.test(p) ? 'longspan' : /\b(gi|corrugated|yero)\b/.test(p) ? 'gi' : '',
      base: (type, tier) => tier === 'eco' ? 'gi' : 'longspan',
      note: v => (v === 'longspan' ? 'Long-span' : 'GI corrugated') + ' roofing sheets, as your description asks.' },
    fixtureGrade: { types: ['restroom', 'ensuite'], needs: 'plumbing', skus: { 'PL-007': 'economy', 'PL-008': 'premium' },
      text: () => '', base: (type, tier) => tier === 'eco' ? 'economy' : 'premium',
      note: v => (v === 'economy' ? 'An economy' : 'A dual-flush') + ' toilet, as your description asks. To change it, pick Plumbing fixtures in step 2.' }
  };
  /* products that do the same job as one already on the list, so an extra like these is left out */
  const SAME_JOB = [['RF-005', 'AD-012', 'AD-013', 'AD-014', 'AD-015', 'AD-016'], ['HW-005', 'HW-FN1', 'HW-FN1H', 'HW-FN2', 'HW-FN2H', 'HW-FN3'], ['LW-001', 'LW-O34'], ['DH-004', 'DH-016', 'DH-017']];

  /* the template Estimate AI chose, if it fits this kind of project (area or small); "custom" needs its own items */
  function aiType(ai, small) {
    if (!ai || ai.understood === false) return null;
    if (ai.type === 'custom') return ai.items && ai.items.length ? 'custom' : null;
    return TYPES[ai.type] && !!TYPES[ai.type].small === !!small ? ai.type : null;
  }

  /**
   * generate({prompt, sqm, budget:'eco'|'mid'|'pre', spec, includes, ai, aiModel})
   * ai: the plan from ask(). Its template, scope and items are used; quantities and prices still come from here.
   */
  function generate(opts) {
    const spec = opts.spec || {};
    let ai = aiType(opts.ai, spec.small) ? opts.ai : null;
    let type = opts.type || (ai && aiType(ai, spec.small)) || (spec.small ? detectSmall(opts.prompt) : detectType(opts.prompt, spec));
    /* a bedroom with its own bathroom is no template of Estimate AI's: whichever it picked (the bedroom, the restroom or a custom list),
       the two-part list covers both rooms. A custom list's items are a whole list of their own, not extras, so they are left out */
    if (ai && !opts.type && !spec.small && /^(bedroom|restroom|custom)$/.test(type) && detectType(opts.prompt, spec, true) === 'ensuite') {
      if (type === 'custom') ai = Object.assign({}, ai, { items: [] });
      type = 'ensuite';
    }
    const custom = type === 'custom';
    const T = custom ? { title: 'Custom project', icon: '', small: !!spec.small } : TYPES[type];
    const A = T.small ? 0 : Math.max(0.5, parseFloat(opts.sqm) || areaFromPrompt(opts.prompt) || 6);
    const tier = opts.budget || 'mid';
    const p = (opts.prompt || '').toLowerCase();
    let inc = opts.includes;
    const own = Array.isArray(spec.includes) && !!(spec.small || spec.scopeTouched); // the customer's own ticks (a small project's are always theirs)
    if (!inc) {
      inc = custom ? [] : defaultScope(type, tier, p);
      /* the ticks on step 2, even none, when the customer chose them or the page set them from the last list */
      if (Array.isArray(spec.includes) && (spec.includes.length || own || spec.scopeFromList)) inc = spec.includes.slice();
      if (ai && Array.isArray(ai.includes)) {
        /* Estimate AI only adds to the customer's own ticks (on a small project, only a part the description asks for);
           it replaces ticks the page set, except on a bedroom with its bathroom, which it read as one room */
        if (own || type === 'ensuite') inc = inc.concat(ai.includes.filter(k => !inc.includes(k) && (!spec.small || (ASKS[k] && ASKS[k].test(p)))));
        else inc = ai.includes.slice();
      }
      if (!custom) inc = inc.filter(k => SCOPE_KEYS[type].includes(k));
    }
    /* the choices this template makes (floor tile, roofing sheet, toilet), and whether the room's walls are already there */
    const ctype = (spec.constructionType || '').toLowerCase();
    const picked = {}, notes = [];
    Object.keys(CHOICES).forEach(field => {
      const c = CHOICES[field];
      if (custom || !c.types.includes(type) || spec[field] || (c.needs && !inc.includes(c.needs))) return; // the toilet comes with plumbing
      /* Estimate AI's pick counts when its own template has the choice: a toilet it adds to a bedroom list is no choice of grade */
      const v = ai && c.types.includes(ai.type) ? ((c.ai && /^[a-z]+$/.test(ai[c.ai] || '') && Object.values(c.skus).includes(ai[c.ai]) && ai[c.ai]) || (ai.items || []).map(l => l && c.skus[l.sku]).find(Boolean) || '') : c.text(p);
      if (!v) return;
      picked[field] = v;
      if (v !== c.base(type, tier)) notes.push(c.note(v));
    });
    /* when Estimate AI's scope differs from the ticks on step 2, say so (the page then ticks step 2 to match the list) */
    if (ai && !custom && !opts.includes && Array.isArray(spec.includes)) {
      const shown = spec.includes.filter(k => SCOPE_KEYS[type].includes(k)), out = own || type === 'ensuite' ? [] : shown.filter(k => !inc.includes(k)), added = inc.filter(k => !shown.includes(k));
      const say = a => listOf(a.map(k => KEY_NAMES[k] || k)), it = a => a.length > 1 ? 'them' : 'it';
      if (out.length) notes.push('Estimate AI left out ' + say(out) + ', which your description doesn’t ask for. Tick ' + it(out) + ' on step 2 to add ' + it(out) + '.');
      if (added.length) notes.push('Estimate AI added ' + say(added) + ' from your description.');
    }
    const walls = ai && /^(new|existing)$/.test(ai.walls || '') ? ai.walls
      : /renovat|remodel|repair/.test(ctype) ? 'existing' : /new construction|addition|extension/.test(ctype) ? 'new'
      : /\b(renovat|remodel|repair|retil|upgrad)\w*|\bexisting\b/.test(p) ? 'existing' : 'new';
    const existingWalls = walls === 'existing' && (type === 'restroom' || type === 'bedroom' || type === 'ensuite');
    const bspec = Object.assign({}, spec, picked, { existingWalls }), bath = type === 'ensuite' ? bathOf(p, A) : null;
    const raw = custom ? [] : bath ? ensuite(A, bath.sqm, tier, inc, bspec) : build(type, A, tier, inc, bspec);
    /* Estimate AI's items: the whole list for a custom project, or extras the template doesn't cover.
       A product already on the list, another choice for one it chose, or one that does the same job is never added. */
    if (ai && ai.items && ai.items.length) {
      const have = new Set(raw.flatMap(c => c.items.map(l => l.sku)));
      /* "Extra:" asks for more of a product the list already has (more lights, wall tiles past the backsplash) */
      if (!custom) ai.items.forEach(l => {
        if (!l || !(l.qty > 0) || !have.has(l.sku) || !/^\s*extra\b/i.test(l.reason || '')) return;
        const line = raw.flatMap(c => c.items).find(x => x.sku === l.sku), n = Math.ceil(l.qty), why = l.reason.replace(/^\s*extra\b\s*:?\s*/i, '');
        line.qty += n; line.note = (line.note ? line.note + '; ' : '') + 'plus ' + n + (why ? ' (' + why + ')' : ' from your description');
      });
      const choice = sku => !custom && Object.values(CHOICES).some(c => c.types.includes(type) && c.skus[sku]);
      const sameJob = sku => !custom && SAME_JOB.some(g => g.includes(sku) && g.some(s => s !== sku && have.has(s)));
      const hinge = sku => spec.small && /^DH-0(04|16|17)$/.test(sku) && !/\b(doors?|hinges?|pinto|bisagra|cabinets?|cupboards?|wardrobes?)\b/.test(p); // no doors, no hinges
      const extra = ai.items.filter(l => l && !have.has(l.sku) && !choice(l.sku) && !sameJob(l.sku) && !hinge(l.sku) && Catalog.bySku(l.sku) && l.qty > 0)
        .map(l => ({ sku: l.sku, qty: Math.ceil(l.qty), note: l.reason || '', ai: true }));
      if (custom) {
        const groups = new Map();
        extra.forEach(l => {
          const c = Catalog.category(Catalog.bySku(l.sku).catId);
          const k = c ? c.id : 0;
          if (!groups.has(k)) groups.set(k, { id: 'ai-' + k, label: c ? c.name : 'Materials', items: [] });
          groups.get(k).items.push(l);
        });
        groups.forEach(g => raw.push(g)); // in Estimate AI's order: it lists the main materials first
      } else if (extra.length) raw.push({ id: 'ai', label: 'Added from your description', items: extra });
    }
    if (bath) notes.push('This list has two parts: the bedroom (' + num(A - bath.sqm) + ' sqm) and its bathroom (' + num(bath.sqm) + ' sqm' + (bath.given ? ', from your description).'
      : ', a typical size). If your bathroom is bigger or smaller, add its size to your description, for example “bathroom 2 x 1.5 m”.'));
    if (existingWalls) notes.push('The room’s walls stay, so this list has no hollow blocks or wall bars, only cement and sand for the floor and patching.');
    else if (bath) notes.push('Footings, the floor slab, columns, beams and the roof are not on this list. It counts four new walls around the room and two inside it for the bathroom; a room that shares a wall with the house needs fewer blocks.');
    else if (type === 'bedroom' || type === 'restroom') notes.push('Footings, the floor slab, columns, beams and the roof are not on this list. It counts four new walls; a room that shares a wall with the house needs fewer blocks.');
    if (type === 'roofing' && !ai) notes.push('The area is the sloped roof, which is bigger than the floor under it: a 6 × 8 m house has about 73 sqm of roof with the eaves and slope.');
    if (type === 'kitchen' && inc.includes('plumbing')) notes.push('The sink drain needs a 2-inch PVC pipe, which we don’t stock yet. Ask our staff for one.');
    let materials = 0, lineCount = 0;
    const categories = raw.map(c => {
      const items = c.items.map(l => {
        const p = Catalog.bySku(l.sku);
        if (!p) return null;
        lineCount++;
        const line = p.price * l.qty; materials += line;
        return { id: p.id, sku: p.sku, name: p.name, brand: p.brand, unit: p.unit, price: p.price, qty: l.qty, line, note: l.note, stock: p.stock, catId: p.catId, short: l.qty > p.stock, ai: !!l.ai };
      }).filter(Boolean);
      return { id: c.id, label: c.label, items, total: items.reduce((a, i) => a + i.line, 0), work: c.work };
    }).filter(c => c.items.length);

    const upper = !T.small && /2nd|3rd|4th/.test(spec.floorLevel || '');
    if (T.small) { notes.push('Small project: labor is not included. If you want a carpenter, ask our staff for a quote.'); notes.push('We can cut plywood to your sizes at the counter. Bring your cut list.'); }
    else if (upper) notes.push('Labor is 25% higher above the ground floor: the materials are carried up by hand.');
    if (/narrow|limited/i.test(spec.siteAccess || '')) notes.push('Limited site access. Let us know so we can send a smaller truck.');
    if (/soft|filled/i.test(spec.soilCondition || '') && (type === 'fence' || type === 'bedroom' || type === 'ensuite')) notes.push('Soft or filled soil may need deeper footings; consult an engineer.');
    if (spec.hasBlueprint) notes.push('Your plan stays on this device. Bring it when you order or visit, and our staff can check the quantities with you.');
    if (inc.includes('heater')) notes.push('Water heaters are special-order items; ask our staff for available models.');
    const short = categories.flatMap(c => c.items).filter(i => i.short);
    if (short.length) notes.push((short.length === 1 ? '1 item exceeds' : short.length + ' items exceed') + ' current stock. We will reserve what is available and restock the rest.');

    const L = T.small ? { labor: 0, parts: [] } : laborOf(categories, upper), labor = L.labor;
    const contingency = Math.round(materials * 0.10);
    return {
      type, title: (ai && ai.title) || T.title, icon: T.icon, small: !!T.small, dims: T.small ? spec.dims : null, sqm: A, budget: tier, includes: inc,
      categories, materials, lineCount, laborPct: materials ? labor / materials : 0, labor, laborParts: L.parts, laborUpper: upper, contingency, grand: Math.round(materials) + labor + contingency, notes,
      ai: ai ? { summary: ai.summary || '', assumptions: ai.assumptions || [], tips: ai.tips || [], model: opts.aiModel || '' } : null
    };
  }

  /* what a budget level changes, in the customer's words: [one, several] */
  const LEVEL_WORDS = { 'PL-007': ['economy toilet'], 'PL-008': ['dual-flush toilet'], 'TL-001': ['ceramic floor tiles'], 'TL-003': ['porcelain floor tiles'],
    'EL-006': ['LED bulb', 'LED bulbs'], 'EL-007': ['LED downlight', 'LED downlights'], 'EL-009': ['exhaust fan'],
    'RF-001': ['GI corrugated sheets'], 'RF-002': ['long-span pre-painted sheets'] };
  /**
   * The budget levels worth offering for a project, cheapest first: [{ budget, est, what }]. Takes generate()'s options.
   * Mid-range is always one of them. Economy and Premium are there only when they change the list and move its price the right way:
   * the shelf has one grade of many items (one wall paint, one shower set), so some projects have a single level. When the store adds
   * a better or cheaper item, or corrects a price, the level comes back on its own. Each level is also tried at 100 sqm, so that
   * rounding up to whole tiles on a tiny floor can't make a level come and go as the size changes.
   */
  function budgets(opts) {
    const at = (budget, sqm) => generate(Object.assign({}, opts, { budget }, sqm ? { sqm } : null));
    const mid = at('mid'), sizes = mid.small ? [0] : [0, 100], usual = sizes.map(s => s ? at('mid', s) : mid);
    const moves = (budget, way) => sizes.every((s, n) => way * (at(budget, s).grand - usual[n].grand) > 0);
    const out = [moves('eco', -1) && 'eco', 'mid', moves('pre', 1) && 'pre'].filter(Boolean).map(budget => ({ budget, est: budget === 'mid' ? mid : at(budget) }));
    const lists = out.map(l => { const m = new Map(); l.est.categories.forEach(c => c.items.forEach(i => m.set(i.sku, (m.get(i.sku) || 0) + i.qty))); return m; });
    out.forEach((l, n) => {
      const rest = lists.filter((x, m) => m !== n);
      const words = [...lists[n]].filter(([sku]) => LEVEL_WORDS[sku] && rest.some(x => !x.has(sku))).map(([sku, qty]) => LEVEL_WORDS[sku][qty > 1 ? 1 : 0] || LEVEL_WORDS[sku][0]);
      if (!lists[n].has('EL-009') && rest.some(x => x.has('EL-009'))) words.push('no exhaust fan');
      const s = words.join(', ') + (words.length === 1 && words[0] === 'exhaust fan' ? ' included' : '');
      l.what = s.charAt(0).toUpperCase() + s.slice(1);
    });
    return out;
  }

  /* ---- Estimate AI: Google Gemini reads the description, through the estimate-ai Edge Function ----
     The Gemini key stays in Supabase; the browser only sends the site's public key. Rejects when the function
     is missing, busy or slow, so the page can fall back to the keyword rules. Resolves to { plan, model }. */
  const AI_URL = (() => {
    const c = global.VH_DB || {}, u = String(c.url || '').replace(/\/+$/, '');
    return u && c.key ? u + '/functions/v1/estimate-ai' : '';
  })();
  async function ask(body, ms) {
    if (!AI_URL) throw Object.assign(new Error('Estimate AI needs the online database.'), { code: 'offline' });
    const key = global.VH_DB.key, ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms || 45000); // the function itself stops at about 33 s
    const headers = { 'Content-Type': 'application/json', apikey: key };
    if (!/^sb_/.test(key)) headers.Authorization = 'Bearer ' + key; // legacy anon key
    try {
      const res = await fetch(AI_URL, { method: 'POST', headers, body: JSON.stringify(body), signal: ctl.signal });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || !json.ok || !json.plan) {
        throw Object.assign(new Error((json && json.message) || 'Estimate AI is unavailable.'), { code: (json && json.error) || (res.status === 404 ? 'not_configured' : 'http_' + res.status), status: res.status });
      }
      return { plan: json.plan, model: json.model || '' };
    } catch (e) {
      if (e.name === 'AbortError') throw Object.assign(new Error('Estimate AI took too long.'), { code: 'timeout' });
      if (!e.code) e.code = 'network';
      throw e;
    } finally { clearTimeout(timer); }
  }

  global.Estimator = { generate, budgets, defaultScope, ask, laborOf, detectType, detectSmall, areaFromPrompt, dimsFromPrompt, TYPES, INCLUDE_DEFAULTS, SCOPE_KEYS, LABOR };
})(window);
