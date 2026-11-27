// Petit éditeur de photo de l'app d'encodage (Jérôme, 27/11/2026) : retoucher sans passer par l'outil du téléphone.
// Recadrage à la main (cadre à tirer par les coins, proportions libre / 4:3 / carré), rotation d'un quart de tour,
// luminosité, contraste, et choix de la photo de départ : améliorée, améliorée sans flou du fond, ou originale.
// Tout se fait sur le téléphone. L'originale n'est jamais modifiée : on peut toujours y revenir.
window.Editeur = (() => {
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const charger = src => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = src });
  const toile = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c };
  let css = false;
  function style() {
    if (css) return; css = true;
    const s = document.createElement("style");
    s.textContent = `.edit{position:fixed;inset:0;z-index:50;background:#111;color:#fff;display:flex;flex-direction:column;font-family:var(--body,system-ui)}
.edit .hd{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:calc(10px + env(safe-area-inset-top,0px)) 14px 8px}
.edit .hd b{font-family:var(--display,system-ui);font-size:20px}
.edit .zone{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;padding:8px 14px}
.edit .edz{position:relative;touch-action:none;overflow:hidden;line-height:0}
.edit canvas{display:block;max-width:calc(100vw - 28px);max-height:calc(100vh - 360px)}
.edit .cb{position:absolute;border:2px solid #ffd800;box-shadow:0 0 0 9999px rgba(0,0,0,.5);box-sizing:border-box;cursor:move}
.edit .cb i{position:absolute;width:30px;height:30px;border:4px solid #ffd800;box-sizing:border-box}
.edit .cb i[data-c="nw"]{left:-4px;top:-4px;border-right:0;border-bottom:0}.edit .cb i[data-c="ne"]{right:-4px;top:-4px;border-left:0;border-bottom:0}
.edit .cb i[data-c="sw"]{left:-4px;bottom:-4px;border-right:0;border-top:0}.edit .cb i[data-c="se"]{right:-4px;bottom:-4px;border-left:0;border-top:0}
.edit .outils{padding:8px 14px calc(12px + env(safe-area-inset-bottom,0px));display:flex;flex-direction:column;gap:8px;max-width:560px;width:100%;box-sizing:border-box;margin:0 auto}
.edit .rg{display:flex;gap:6px;flex-wrap:wrap}
.edit .rg button{min-height:42px;padding:6px 12px;border-radius:21px;border:2px solid #555;background:#222;color:#fff;font:inherit;font-weight:700;font-size:15px}
.edit .rg button.sel{background:#ffd800;border-color:#ffd800;color:#1d2328}
.edit label{display:flex;align-items:center;gap:10px;font-size:15px;font-weight:700}.edit label span{flex:0 0 92px}.edit input[type=range]{flex:1;accent-color:#ffd800;height:30px}
.edit .bas{display:flex;gap:10px;margin-top:4px}
.edit .bas button{flex:1;min-height:56px;border-radius:14px;border:0;font:inherit;font-weight:800;font-size:19px}
.edit .bas .ok{background:#ffd800;color:#1d2328}.edit .bas .non{background:#333;color:#fff}
.edit .msg{font-size:14px;color:#bbb;min-height:18px}`;
    document.head.appendChild(s);
  }

  /** ouvrir({orig, amel, fond}) : promesse de la nouvelle photo (dataURL jpeg) ou null si annulé. */
  function ouvrir({ orig, amel }) {
    style();
    return new Promise(async fin => {
      const sources = { a: amel || null, o: orig, s: null };   // s : améliorée sans flou du fond (calculée au besoin)
      let choix = amel ? "a" : "o", img = await charger(sources[choix]), rot = 0, ratio = 0, lum = 0, con = 0;
      let cadre = { x: 0, y: 0, w: 1, h: 1 };                 // en fraction de l'image tournée
      const el = document.createElement("div"); el.className = "edit";
      el.innerHTML = `<div class="hd"><b>Retoucher la photo</b><span class="msg" id="edMsg"></span></div>
        <div class="zone"><div class="edz" id="edz"><canvas id="edC"></canvas><div class="cb" id="edB"><i data-c="nw"></i><i data-c="ne"></i><i data-c="sw"></i><i data-c="se"></i></div></div></div>
        <div class="outils">
          <div class="rg" id="edSrc">${amel ? `<button data-src="a">Améliorée</button><button data-src="s">Sans flou du fond</button>` : ""}<button data-src="o">Originale</button></div>
          <div class="rg"><button id="edG" aria-label="Tourner à gauche">↺ Tourner</button><button id="edD" aria-label="Tourner à droite">↻</button>
            <button data-r="0">Cadre libre</button><button data-r="1.3333">4:3</button><button data-r="1">Carré</button><button id="edZ">Tout</button></div>
          <label><span>Luminosité</span><input type="range" id="edL" min="-50" max="50" value="0"></label>
          <label><span>Contraste</span><input type="range" id="edK" min="-50" max="50" value="0"></label>
          <div class="bas"><button class="non" id="edNon">Annuler</button><button class="ok" id="edOk">Valider</button></div></div>`;
      document.body.appendChild(el);
      const $ = s => el.querySelector(s), C = $("#edC"), B = $("#edB"), msg = t => $("#edMsg").textContent = t || "";
      const filtre = () => `brightness(${1 + lum / 100}) contrast(${1 + con / 100})`;
      // image tournée, en taille d'affichage
      function tournee(w) { const q = rot % 2, W = q ? img.height : img.width, H = q ? img.width : img.height, k = w ? Math.min(1, w / Math.max(W, H)) : 1;
        const c = toile(W * k, H * k), x = c.getContext("2d"); x.imageSmoothingQuality = "high";
        x.translate(c.width / 2, c.height / 2); x.rotate(rot * Math.PI / 2); x.drawImage(img, -img.width * k / 2, -img.height * k / 2, img.width * k, img.height * k); return c }
      function dessiner() { const t = tournee(900); C.width = t.width; C.height = t.height; C.getContext("2d").drawImage(t, 0, 0); C.style.filter = filtre(); placer() }
      function placer() { const r = C.getBoundingClientRect(); B.style.left = cadre.x * r.width + "px"; B.style.top = cadre.y * r.height + "px"; B.style.width = cadre.w * r.width + "px"; B.style.height = cadre.h * r.height + "px" }
      function sel() { el.querySelectorAll("[data-src]").forEach(b => b.classList.toggle("sel", b.dataset.src === choix));
        el.querySelectorAll("[data-r]").forEach(b => b.classList.toggle("sel", +b.dataset.r === ratio)) }
      // cadre aux proportions choisies, le plus grand possible et centré
      function appliquerRatio() { if (!ratio) return; const r = C.getBoundingClientRect(), A = r.width / r.height;
        let w = 1, h = A / ratio; if (h > 1) { h = 1; w = ratio / A } cadre = { x: (1 - w) / 2, y: (1 - h) / 2, w, h }; placer() }
      // tirer un coin ou déplacer le cadre
      let drag = null;
      B.addEventListener("pointerdown", e => { e.preventDefault(); B.setPointerCapture(e.pointerId); const r = C.getBoundingClientRect();
        drag = { c: e.target.dataset.c || "m", x0: e.clientX, y0: e.clientY, k: { ...cadre }, W: r.width, H: r.height } });
      B.addEventListener("pointermove", e => { if (!drag) return; const dx = (e.clientX - drag.x0) / drag.W, dy = (e.clientY - drag.y0) / drag.H, k = drag.k, m = .08;
        let { x, y, w, h } = k;
        if (drag.c === "m") { x = Math.min(1 - w, Math.max(0, k.x + dx)); y = Math.min(1 - h, Math.max(0, k.y + dy)) }
        else { let x1 = k.x + k.w, y1 = k.y + k.h;
          if (drag.c.includes("w")) x = Math.min(x1 - m, Math.max(0, k.x + dx)); else x1 = Math.max(x + m, Math.min(1, x1 + dx));
          if (drag.c.includes("n")) y = Math.min(y1 - m, Math.max(0, k.y + dy)); else y1 = Math.max(y + m, Math.min(1, y1 + dy));
          w = x1 - x; h = y1 - y;
          if (ratio) { const A = drag.W / drag.H; h = Math.min(w * A / ratio, drag.c.includes("n") ? y1 : 1 - y); w = h * ratio / A;
            if (drag.c.includes("w")) x = x1 - w; if (drag.c.includes("n")) y = y1 - h } }
        cadre = { x, y, w, h }; placer() });
      B.addEventListener("pointerup", () => drag = null); B.addEventListener("pointercancel", () => drag = null);
      addEventListener("resize", placer);
      el.querySelectorAll("[data-src]").forEach(b => b.onclick = async () => { const v = b.dataset.src; if (v === choix) return;
        if (v === "s" && !sources.s) { msg("Calcul sans flou du fond…"); try { const c = toile(1, 1), o = await charger(orig); c.width = o.width; c.height = o.height; c.getContext("2d").drawImage(o, 0, 0);
          sources.s = (await PhotoOpti.ameliorer(c, { mode: "ensemble", fond: false })).url } catch (e) { msg("Pas possible sur ce téléphone"); return } msg() }
        choix = v; img = await charger(sources[v]); rot = 0; cadre = { x: 0, y: 0, w: 1, h: 1 }; sel(); dessiner(); appliquerRatio() });
      $("#edG").onclick = () => { rot = (rot + 3) % 4; cadre = { x: 0, y: 0, w: 1, h: 1 }; dessiner(); appliquerRatio() };
      $("#edD").onclick = () => { rot = (rot + 1) % 4; cadre = { x: 0, y: 0, w: 1, h: 1 }; dessiner(); appliquerRatio() };
      el.querySelectorAll("[data-r]").forEach(b => b.onclick = () => { ratio = +b.dataset.r; sel(); if (ratio) appliquerRatio() });
      $("#edZ").onclick = () => { ratio = 0; cadre = { x: 0, y: 0, w: 1, h: 1 }; sel(); placer() };
      $("#edL").oninput = e => { lum = +e.target.value; C.style.filter = filtre() };
      $("#edK").oninput = e => { con = +e.target.value; C.style.filter = filtre() };
      const fermer = v => { removeEventListener("resize", placer); el.remove(); fin(v) };
      $("#edNon").onclick = () => fermer(null);
      $("#edOk").onclick = () => {
        const t = tournee(0), sx = Math.round(cadre.x * t.width), sy = Math.round(cadre.y * t.height), sw = Math.round(cadre.w * t.width), sh = Math.round(cadre.h * t.height);
        const k = Math.min(1, 1600 / Math.max(sw, sh)), c = toile(sw * k, sh * k), x = c.getContext("2d", { willReadFrequently: true });
        x.imageSmoothingQuality = "high"; x.drawImage(t, sx, sy, sw, sh, 0, 0, c.width, c.height);
        if (lum || con) { const b = 1 + lum / 100, q = 1 + con / 100, L = new Uint8ClampedArray(256);
          for (let v = 0; v < 256; v++) L[v] = (v * b - 128) * q + 128;
          const im = x.getImageData(0, 0, c.width, c.height), d = im.data; for (let i = 0; i < d.length; i += 4) { d[i] = L[d[i]]; d[i + 1] = L[d[i + 1]]; d[i + 2] = L[d[i + 2]] }
          x.putImageData(im, 0, 0) }
        fermer(c.toDataURL("image/jpeg", .85)) };
      sel(); dessiner();
    });
  }
  return { ouvrir };
})();
