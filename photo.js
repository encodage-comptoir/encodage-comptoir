// Optimisation des photos de l'app d'encodage, entièrement sur le téléphone (sans internet une fois chargée).
// Demande de Jérôme du 27/11/2026 : chaque photo passe par un outil qui la rend la plus vendeuse possible pour le site,
// et qui dit à la personne ce qui ne va pas (trop sombre, floue, objet trop petit ou coupé, fond chargé).
//
// 1. Détourage : petit modèle U²-Net « p » (4,5 Mo, licence Apache 2.0, essai/modeles/u2netp.onnx) qui trouve l'objet principal.
//    Sans le modèle (pas encore téléchargé), on compare chaque point à la couleur des bords : marche bien devant un fond uni.
// 2. Lumière et couleurs : balance des blancs sur les zones neutres (le fond du mini labo, un mur), niveaux, exposition.
// 3. Cadrage sur l'objet (vue d'ensemble seulement), fond légèrement flouté et éclairci pour mettre le matériau en avant.
// 4. Conseils : au plus deux, les plus importants d'abord.
// L'original est toujours gardé : on peut revenir à la photo d'origine d'un toucher.
window.PhotoOpti = (() => {
  const S = 320;                       // taille d'entrée du modèle
  let ses = null, attente = null, ortAttente = null;

  // Moteur ONNX partagé avec la reconnaissance de catégorie (un seul chargement).
  function ort() {
    if (window.ort) return Promise.resolve(window.ort);
    return ortAttente ??= new Promise((ok, ko) => {
      const s = document.createElement("script"); s.src = "essai/vendor/ort.wasm.min.js";
      s.onload = () => { window.ort.env.wasm.numThreads = 1; window.ort.env.wasm.wasmPaths = new URL("essai/vendor/", document.baseURI).href; ok(window.ort) };
      s.onerror = () => { ortAttente = null; ko(new Error("moteur")) }; document.head.appendChild(s);
    });
  }
  function charger() {
    if (ses) return Promise.resolve(ses);
    return attente ??= (async () => {
      try {
        const o = await ort(), r = await fetch("essai/modeles/u2netp.onnx");
        if (!r.ok) throw new Error(r.status);
        ses = await o.InferenceSession.create(new Uint8Array(await r.arrayBuffer()), { executionProviders: ["wasm"] });
        return ses;
      } catch (e) { attente = null; return null }
    })();
  }

  const toile = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c };
  const ctx = c => c.getContext("2d", { willReadFrequently: true });

  // Carte 320×320 de « l'objet » (0 à 1).
  async function masqueModele(src) {
    const s = await charger(); if (!s) return null;
    const t = toile(S, S), x = ctx(t); x.imageSmoothingQuality = "high"; x.drawImage(src, 0, 0, S, S);
    const d = x.getImageData(0, 0, S, S).data, n = S * S, f = new Float32Array(3 * n);
    let mx = 1; for (let i = 0; i < 4 * n; i++) if ((i & 3) !== 3 && d[i] > mx) mx = d[i];
    const M = [.485, .456, .406], E = [.229, .224, .225];
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) f[c * n + i] = (d[4 * i + c] / mx - M[c]) / E[c];
    const o = window.ort, out = await s.run({ [s.inputNames[0]]: new o.Tensor("float32", f, [1, 3, S, S]) }), m = out[s.outputNames[0]].data;
    let lo = Infinity, hi = -Infinity; for (const v of m) { if (v < lo) lo = v; if (v > hi) hi = v }
    const r = new Float32Array(n); for (let i = 0; i < n; i++) r[i] = (m[i] - lo) / (hi - lo + 1e-6);
    return r;
  }
  // Sans modèle : distance à la couleur des bords (fond uni du mini labo), seuil d'Otsu. null si les bords sont trop variés.
  function masqueBords(src) {
    const t = toile(S, S), x = ctx(t); x.drawImage(src, 0, 0, S, S); const d = x.getImageData(0, 0, S, S).data, n = S * S;
    const bord = []; for (let i = 0; i < S; i++) for (const [a, b] of [[i, 0], [i, S - 1], [0, i], [S - 1, i]]) bord.push(4 * (b * S + a));
    const med = [0, 1, 2].map(c => { const v = bord.map(k => d[k + c]).sort((p, q) => p - q); return v[v.length >> 1] });
    const dist = k => Math.hypot(d[k] - med[0], d[k + 1] - med[1], d[k + 2] - med[2]);
    const db = bord.map(dist).sort((p, q) => p - q); if (db[Math.floor(db.length * .8)] > 45) return null;   // bords trop chargés
    const D = new Float32Array(n), h = new Array(256).fill(0);
    for (let i = 0; i < n; i++) { D[i] = Math.min(255, dist(4 * i)); h[D[i] | 0]++ }
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * h[i];
    let sB = 0, wB = 0, best = 0, th = 40;
    for (let i = 0; i < 256; i++) { wB += h[i]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += i * h[i];
      const v = wB * wF * (sB / wB - (sum - sB) / wF) ** 2; if (v > best) { best = v; th = i } }
    th = Math.max(th, 30); const r = new Float32Array(n);
    for (let i = 0; i < n; i++) r[i] = Math.max(0, Math.min(1, (D[i] - th * .6) / (th * .8)));
    return r;
  }

  // Lecture du masque : surface, boîte englobante, centre, netteté de la séparation.
  function lireMasque(m) {
    let a = 0, amb = 0, x0 = S, y0 = S, x1 = -1, y1 = -1, cx = 0, cy = 0;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const v = m[y * S + x];
      if (v > .15 && v < .85) amb++;
      if (v > .5) { a++; cx += x; cy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y } }
    const n = S * S, aire = a / n;
    return { aire, amb: amb / n, x0: x0 / S, y0: y0 / S, x1: (x1 + 1) / S, y1: (y1 + 1) / S, cx: a ? cx / a / S : .5, cy: a ? cy / a / S : .5,
      fiable: aire > .04 && aire < .9 && amb / n < .12 && a > 0 };
  }

  // Mesures sur une petite image (400 px) : lumière de l'objet et du fond, reflets, netteté, fond chargé, couleur des zones neutres.
  function mesurer(src, m, z) {
    const k = 400 / Math.max(src.width, src.height), w = Math.max(8, Math.round(src.width * k)), h = Math.max(8, Math.round(src.height * k));
    const t = toile(w, h), x = ctx(t); x.drawImage(src, 0, 0, w, h); const d = x.getImageData(0, 0, w, h).data;
    const g = new Float32Array(w * h), mm = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let X = 0; X < w; X++) { const i = y * w + X;
      g[i] = .299 * d[4 * i] + .587 * d[4 * i + 1] + .114 * d[4 * i + 2];
      mm[i] = m ? m[Math.min(S - 1, (y * S / h) | 0) * S + Math.min(S - 1, (X * S / w) | 0)] : 1 }
    let so = 0, no = 0, sf = 0, nf = 0, clip = 0, gf = 0, ngf = 0; const lums = [];
    const neutre = [0, 0, 0, 0]; let s = 0, s2 = 0, nl = 0;
    const bx0 = m && z.fiable ? Math.floor(z.x0 * w) : Math.floor(w * .15), bx1 = m && z.fiable ? Math.ceil(z.x1 * w) : Math.ceil(w * .85);
    const by0 = m && z.fiable ? Math.floor(z.y0 * h) : Math.floor(h * .15), by1 = m && z.fiable ? Math.ceil(z.y1 * h) : Math.ceil(h * .85);
    for (let y = 1; y < h - 1; y++) for (let X = 1; X < w - 1; X++) { const i = y * w + X, v = g[i], objet = !m || !z.fiable ? true : mm[i] > .5;
      lums.push(v);
      if (objet) { so += v; no++; if (v > 250) clip++ } else { sf += v; nf++;
        gf += Math.abs(g[i + 1] - g[i - 1]) + Math.abs(g[i + w] - g[i - w]); ngf++ }
      if (X >= bx0 && X < bx1 && y >= by0 && y < by1 && (!m || !z.fiable || mm[i] > .5)) { const l = g[i - 1] + g[i + 1] + g[i - w] + g[i + w] - 4 * v; s += l; s2 += l * l; nl++ }
      // zones neutres (peu colorées, ni noires ni brûlées) : servent à la balance des blancs. Le fond d'abord, s'il est sûr.
      if ((!m || !z.fiable || mm[i] < .3 || z.aire > .75)) { const r = d[4 * i], gg = d[4 * i + 1], b = d[4 * i + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
        if (mx > 60 && mx < 250 && (mx - mn) / mx < .22) { neutre[0] += r; neutre[1] += gg; neutre[2] += b; neutre[3]++ } } }
    lums.sort((a, b) => a - b); const q = p => lums[Math.min(lums.length - 1, Math.floor(lums.length * p))];
    return { lumObjet: no ? so / no : 128, lumFond: nf ? sf / nf : null, reflets: no ? clip / no : 0, nettete: nl ? s2 / nl - (s / nl) ** 2 : 999,
      fondCharge: ngf ? gf / ngf : 0, neutre: neutre[3] > lums.length * .03 ? neutre.slice(0, 3).map(v => v / neutre[3]) : null, p005: q(.005), p995: q(.995) };
  }

  // Courbes par canal (balance des blancs + niveaux + exposition), appliquées à toute la photo, puis un peu de netteté et de couleur.
  function corriger(c, me) {
    let gain = [1, 1, 1], fait = false;
    if (me.neutre) { const [r, g, b] = me.neutre, gris = (r + g + b) / 3;
      gain = [r, g, b].map(v => 1 + (Math.max(.85, Math.min(1.2, gris / v)) - 1) * .8);
      if (gain.some(v => Math.abs(v - 1) > .03)) fait = true; else gain = [1, 1, 1] }
    const bp = Math.max(0, Math.min(25, me.p005 - 2)), wp = Math.max(205, Math.min(255, me.p995 + 2));
    const objet = Math.max(.05, Math.min(.95, (me.lumObjet - bp) / (wp - bp)));
    let gam = Math.log(.47) / Math.log(objet); gam = Math.max(.72, Math.min(1.3, 1 + (gam - 1) * .7));
    if (bp > 3 || wp < 250 || Math.abs(gam - 1) > .05) fait = true;
    if (!fait) return false;
    const L = [0, 1, 2].map(k => { const t = new Uint8ClampedArray(256);
      for (let v = 0; v < 256; v++) { const u = Math.max(0, Math.min(1, (v * gain[k] - bp) / (wp - bp))); t[v] = 255 * Math.pow(u, gam) } return t });
    const x = ctx(c), im = x.getImageData(0, 0, c.width, c.height), d = im.data;
    for (let i = 0; i < d.length; i += 4) {
      let r = L[0][d[i]], g = L[1][d[i + 1]], b = L[2][d[i + 2]]; const l = .299 * r + .587 * g + .114 * b;
      d[i] = l + (r - l) * 1.08; d[i + 1] = l + (g - l) * 1.08; d[i + 2] = l + (b - l) * 1.08 }
    x.putImageData(im, 0, 0); return true;
  }
  function nettete(c, q = .35) {
    const x = ctx(c), w = c.width, h = c.height, im = x.getImageData(0, 0, w, h), s = new Uint8ClampedArray(im.data), d = im.data;
    for (let y = 1; y < h - 1; y++) for (let X = 1; X < w - 1; X++) { const i = 4 * (y * w + X);
      for (let k = 0; k < 3; k++) { const v = s[i + k], f = (s[i + k - 4] + s[i + k + 4] + s[i + k - 4 * w] + s[i + k + 4 * w]) / 4; d[i + k] = v + q * (v - f) } }
    x.putImageData(im, 0, 0);
  }
  // Flou rapide (réductions successives), qui marche partout, même sans « filter » du canvas (Safari).
  function flou(c, f) {
    let a = c; for (const k of [2, 4, f]) { const b = toile(c.width / k, c.height / k), x = b.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(a, 0, 0, b.width, b.height); a = b }
    const o = toile(c.width, c.height), x = o.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(a, 0, 0, o.width, o.height); return o;
  }

  // Cadre autour de l'objet : marge de 12 %, proportions entre 3:4 et 4:3 (vignettes du site en 4:3).
  function cadre(z, W, H) {
    let x0 = z.x0 * W, x1 = z.x1 * W, y0 = z.y0 * H, y1 = z.y1 * H; const mg = .12 * Math.max(x1 - x0, y1 - y0);
    x0 -= mg; x1 += mg; y0 -= mg; y1 += mg;
    let w = x1 - x0, h = y1 - y0; const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    if (w / h > 4 / 3) h = w * 3 / 4; else if (w / h < 3 / 4) w = h * 3 / 4;
    w = Math.min(w, W); h = Math.min(h, H);
    const x = Math.max(0, Math.min(W - w, cx - w / 2)), y = Math.max(0, Math.min(H - h, cy - h / 2));
    return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
  }

  /**
   * Améliore une photo. src : canvas (déjà réduit à 1600 px). mode : "ensemble" (photo 1 : cadrage, fond) ou "pres" (gros plan).
   * Rend { url, conseils:[texte], fait:[texte], modele:bool }.
   */
  async function ameliorer(src, { mode = "ensemble", fond = true, qualiteJpeg = .85 } = {}) {
    let m = null, modele = false;
    try { m = await masqueModele(src); modele = !!m } catch (e) { m = null }
    if (!m) m = masqueBords(src);
    const z = m ? lireMasque(m) : { fiable: false, aire: 1 }, me = mesurer(src, m, z), ens = mode === "ensemble";
    const conseils = [], fait = [];
    // Conseils, du plus important au moins important
    if (me.nettete < 60) conseils.push("Floue : tenez le téléphone immobile, touchez l'objet à l'écran pour la mise au point, puis reprenez.");
    if (me.lumObjet < 55) conseils.push("Trop sombre : allumez la lumière ou approchez l'objet d'une fenêtre.");
    else if (me.reflets > .18 || me.lumObjet > 225) conseils.push("Trop de lumière ou un reflet : évitez le soleil direct et le flash.");
    if (z.fiable && me.lumFond != null && me.lumFond - me.lumObjet > 70) conseils.push("Contre-jour : mettez-vous dos à la fenêtre, la lumière doit éclairer l'objet.");
    if (ens && z.fiable) {
      const bords = [z.x0 < .015, z.y0 < .015, z.x1 > .985, z.y1 > .985].filter(Boolean).length;
      if (bords >= 1 && z.aire < .8) conseils.push("L'objet touche le bord : reculez d'un pas pour qu'il soit entier.");
      if (z.aire < .08) conseils.push("L'objet est petit dans la photo : approchez-vous.");
      if (me.fondCharge > 28 && z.aire < .7) conseils.push("Fond chargé : posez l'objet devant le fond du mini labo ou un mur uni.");
    } else if (ens && modele && !z.fiable && z.amb > .12 && z.aire > .05 && z.aire < .8) conseils.push("L'app ne distingue pas bien l'objet : un seul objet dans la photo, devant un fond uni.");
    // Corrections
    let c = toile(src.width, src.height); c.getContext("2d").drawImage(src, 0, 0);
    if (corriger(c, me)) fait.push("lumière et couleurs");
    let zone = { x: 0, y: 0, w: c.width, h: c.height };
    if (ens && z.fiable) { const k = cadre(z, c.width, c.height);
      if (k.w * k.h < .9 * c.width * c.height) { zone = k; fait.push("cadrage sur l'objet");
        if (Math.max(k.w, k.h) < 600 && !conseils.some(t => t.startsWith("L'objet est petit"))) conseils.push("L'objet est petit dans la photo : approchez-vous pour plus de détails.") } }
    if (zone !== null && (zone.w !== c.width || zone.h !== c.height)) { const k = toile(zone.w, zone.h); k.getContext("2d").drawImage(c, zone.x, zone.y, zone.w, zone.h, 0, 0, zone.w, zone.h); c = k }
    nettete(c);
    if (ens && fond && z.fiable && z.aire < .75 && modele) {
      // masque en transparence, recadré comme la photo, adouci par l'agrandissement
      const mk = toile(S, S), mx = mk.getContext("2d"), id = mx.createImageData(S, S);
      for (let i = 0; i < S * S; i++) { id.data[4 * i + 3] = 255 * Math.max(0, Math.min(1, (m[i] - .3) / .4)) }
      mx.putImageData(id, 0, 0);
      const W = src.width, H = src.height, fg = toile(c.width, c.height), fx = fg.getContext("2d");
      fx.drawImage(c, 0, 0); fx.globalCompositeOperation = "destination-in"; fx.imageSmoothingQuality = "high";
      fx.drawImage(mk, zone.x / W * S, zone.y / H * S, zone.w / W * S, zone.h / H * S, 0, 0, c.width, c.height);
      const bg = flou(c, Math.max(8, Math.round(Math.max(c.width, c.height) / 110))), bx = bg.getContext("2d");
      bx.fillStyle = "rgba(255,255,255,.14)"; bx.fillRect(0, 0, bg.width, bg.height);
      bx.drawImage(fg, 0, 0); c = bg; fait.push("fond adouci");
    }
    return { url: c.toDataURL("image/jpeg", qualiteJpeg), conseils: conseils.slice(0, 2), fait, modele, zone: z };
  }

  return { ameliorer, charger, ort, pret: () => !!ses };
})();
