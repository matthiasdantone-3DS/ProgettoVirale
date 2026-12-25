(() => {
  "use strict";

  /* ------------------------------------------------------------------
   *  Modello del simulatore (tutto calcolato nel browser, nessun server)
   *  Modello semplificato a scopo didattico.
   *
   *  rps = utenti * 0,004  (circa 1 utente su 50 è online e fa 1 richiesta ogni 5 s)
   *  Database: 70% letture (la cache ne lascia passare solo il 15%)
   *            + 30% scritture (la coda ne lascia passare solo il 35%)
   *            capacità base 500 query/s; database separato x1,5; copia di lettura x1,6
   *  Server CPU: richieste servite dai server (CDN x0,45; coda x0,85)
   *            + 40% del lavoro del database se è ancora sullo stesso server
   *            capacità 1.000 richieste/s per server
   *  Memoria: 2,0 GB di base (0,8 GB se il database è separato)
   *            + 10 KB per utente, diviso tra i server + 0,4 GB se c'è la coda
   *            limite 8 GB per server
   *  Banda: richieste/s * 0,72 Mbit per risposta (CDN x0,06)
   *            capacità 500 Mbit/s per server
   * ------------------------------------------------------------------ */

  const CFG = {
    minUsers: 10,
    maxUsers: 1000000,
    sliderMax: 2000,
    rpsPerUser: 0.004,
    readShare: 0.7,
    writeShare: 0.3,
    cacheKeep: 0.15,
    queueKeep: 0.35,
    queueCpuFactor: 0.85,
    cdnAppFactor: 0.45,
    cdnBandwidthFactor: 0.06,
    responseMbit: 0.72,
    cpuPerServer: 1000,
    dbCapacity: 500,
    dbSeparateBonus: 1.5,
    replicaBonus: 1.6,
    dbCpuShare: 0.4,
    memLimitGB: 8,
    memBaseWithDb: 2.0,
    memBaseApp: 0.8,
    sessionKBPerUser: 10,
    queueMemGB: 0.4,
    bwPerServer: 500,
    warnAt: 80,
    breakAt: 100,
  };

  const RESOURCES = [
    {
      key: "db",
      name: "Database",
      icon: "🗄️",
      color: "#6366f1",
      unit: "query/s",
      capUnit: "query/s",
      how: "richieste/s × 70% di letture (× 15% con la cache) + 30% di scritture (× 35% con la coda).",
    },
    {
      key: "cpu",
      name: "Server (CPU)",
      icon: "🖥️",
      color: "#f59e0b",
      unit: "richieste/s",
      capUnit: "richieste/s",
      how: "richieste servite dai server (× 45% con la CDN, × 85% con la coda) + 40% del lavoro del database se è ancora sullo stesso server.",
    },
    {
      key: "mem",
      name: "Memoria",
      icon: "🧠",
      color: "#10b981",
      unit: "GB per server",
      capUnit: "GB per server",
      how: "2,0 GB di base (0,8 GB se il database è separato) + 10 KB per utente diviso tra i server + 0,4 GB con la coda. Limite: 8 GB per server.",
    },
    {
      key: "bw",
      name: "Banda",
      icon: "🌐",
      color: "#06b6d4",
      unit: "Mbit/s",
      capUnit: "Mbit/s",
      how: "richieste/s × 0,72 Mbit per risposta (× 6% con la CDN). Limite: 500 Mbit/s per server.",
    },
  ];

  const PIECES = [
    {
      key: "dbSeparato",
      name: "Database separato",
      icon: "🗃️",
      helps: ["db", "cpu", "mem"],
      sentence: "Il database va a vivere su una macchina tutta sua, così non ruba più processore e memoria al server del sito.",
      effect: "Più capacità per il database, meno carico su server e memoria.",
    },
    {
      key: "secondoServer",
      name: "Secondo server",
      icon: "🧱",
      helps: ["cpu", "mem", "bw"],
      sentence: "Aggiungi un'altra macchina uguale e metti davanti un bilanciatore: le richieste si dividono a metà tra i due server.",
      effect: "Raddoppia server, memoria e banda disponibili.",
    },
    {
      key: "cache",
      name: "Cache",
      icon: "⚡",
      helps: ["db"],
      sentence: "Una memoria super veloce (per esempio Redis) tiene da parte le risposte già pronte: il database riceve l'85% in meno di letture.",
      effect: "Meno letture al database.",
    },
    {
      key: "copiaLettura",
      name: "Copia di lettura",
      icon: "📖",
      helps: ["db"],
      sentence: "Una copia identica del database risponde solo alle letture, mentre l'originale pensa alle scritture.",
      effect: "+60% di capacità del database.",
    },
    {
      key: "coda",
      name: "Coda",
      icon: "📬",
      helps: ["db", "cpu"],
      sentence: "Le operazioni lente (email, notifiche, salvataggi pesanti) entrano in fila e vengono fatte dopo, senza far aspettare l'utente.",
      effect: "Meno scritture al database e meno lavoro sul server.",
    },
    {
      key: "cdn",
      name: "CDN",
      icon: "🌍",
      helps: ["bw", "cpu"],
      sentence: "Una rete di server sparsi nel mondo consegna immagini, CSS e JS da vicino all'utente: al tuo server resta pochissima banda da usare.",
      effect: "Banda e richieste al server ridotte al minimo.",
    },
  ];

  const STATUS_LABEL = { ok: "Regge", warn: "Attenzione", broken: "Rotto" };
  const STORAGE_KEY = "progetto-virale-pieces-v1";

  const nf0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 });
  const nf2 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 });

  function fmt(n) {
    if (!isFinite(n)) return "∞";
    if (n >= 100) return nf0.format(n);
    if (n >= 10) return nf1.format(n);
    return nf2.format(n);
  }

  function fmtUsers(n) {
    let r;
    if (n >= 100000) r = Math.round(n / 10000) * 10000;
    else if (n >= 10000) r = Math.round(n / 1000) * 1000;
    else if (n >= 1000) r = Math.round(n / 100) * 100;
    else if (n >= 100) r = Math.round(n / 10) * 10;
    else r = Math.round(n);
    r = Math.min(Math.max(r, CFG.minUsers), CFG.maxUsers);
    return nf0.format(r);
  }

  function sliderToUsers(v) {
    const raw = CFG.minUsers * Math.pow(10, (5 * v) / CFG.sliderMax);
    let r;
    if (raw < 100) r = Math.round(raw);
    else if (raw < 1000) r = Math.round(raw / 10) * 10;
    else if (raw < 10000) r = Math.round(raw / 100) * 100;
    else if (raw < 100000) r = Math.round(raw / 1000) * 1000;
    else r = Math.round(raw / 10000) * 10000;
    return Math.min(Math.max(r, CFG.minUsers), CFG.maxUsers);
  }

  function usersToSlider(u) {
    const t = Math.log10(Math.max(u, CFG.minUsers) / CFG.minUsers) / 5;
    return Math.round(Math.min(Math.max(t, 0), 1) * CFG.sliderMax);
  }

  function statusOf(load) {
    if (load > CFG.breakAt) return "broken";
    if (load >= CFG.warnAt) return "warn";
    return "ok";
  }

  /* ------------------------- Modello ------------------------- */

  function computeModel(users, pieces) {
    const rps = users * CFG.rpsPerUser;
    const servers = pieces.secondoServer ? 2 : 1;

    const dbReads = rps * CFG.readShare * (pieces.cache ? CFG.cacheKeep : 1);
    const dbWrites = rps * CFG.writeShare * (pieces.coda ? CFG.queueKeep : 1);
    const dbWork = dbReads + dbWrites;
    const dbCapacity =
      CFG.dbCapacity *
      (pieces.dbSeparato ? CFG.dbSeparateBonus : 1) *
      (pieces.copiaLettura ? CFG.replicaBonus : 1);
    const dbLoad = (dbWork / dbCapacity) * 100;

    const appRps = rps * (pieces.cdn ? CFG.cdnAppFactor : 1);
    const cpuWork =
      appRps * (pieces.coda ? CFG.queueCpuFactor : 1) +
      (pieces.dbSeparato ? 0 : dbWork * CFG.dbCpuShare);
    const cpuCapacity = CFG.cpuPerServer * servers;
    const cpuLoad = (cpuWork / cpuCapacity) * 100;

    const memBase = pieces.dbSeparato ? CFG.memBaseApp : CFG.memBaseWithDb;
    const sessionsGB = (users * CFG.sessionKBPerUser) / 1048576;
    const memPerServerGB =
      memBase + sessionsGB / servers + (pieces.coda ? CFG.queueMemGB : 0);
    const memLoad = (memPerServerGB / CFG.memLimitGB) * 100;

    const mbps = rps * CFG.responseMbit * (pieces.cdn ? CFG.cdnBandwidthFactor : 1);
    const bwCapacity = CFG.bwPerServer * servers;
    const bwLoad = (mbps / bwCapacity) * 100;

    const load = { db: dbLoad, cpu: cpuLoad, mem: memLoad, bw: bwLoad };
    const status = {
      db: statusOf(dbLoad),
      cpu: statusOf(cpuLoad),
      mem: statusOf(memLoad),
      bw: statusOf(bwLoad),
    };
    const added = PIECES.filter((p) => pieces[p.key]).length;

    return {
      users,
      rps,
      servers,
      load,
      status,
      work: { db: dbWork, cpu: cpuWork, mem: memPerServerGB, bw: mbps },
      capacity: { db: dbCapacity, cpu: cpuCapacity, mem: CFG.memLimitGB, bw: bwCapacity },
      allAdded: added === PIECES.length,
    };
  }

  /* ------------------------- Stato ------------------------- */

  const state = {
    users: CFG.minUsers,
    pieces: loadPieces(),
  };

  function loadPieces() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      const out = {};
      PIECES.forEach((p) => {
        if (parsed && parsed[p.key]) out[p.key] = true;
      });
      return out;
    } catch (err) {
      return {};
    }
  }

  function savePieces() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.pieces));
    } catch (err) {
      /* memorizzazione non disponibile: il simulatore funziona lo stesso */
    }
  }

  function addPiece(key) {
    if (!PIECES.some((p) => p.key === key) || state.pieces[key]) return;
    state.pieces[key] = true;
    savePieces();
    update();
  }

  /* ------------------------- Rendering ------------------------- */

  const $ = (id) => document.getElementById(id);

  function buildResources(model) {
    const brokenList = RESOURCES.filter((r) => model.status[r.key] === "broken").sort(
      (a, b) => model.load[b.key] - model.load[a.key]
    );
    const firstBroken = brokenList[0];
    const warnList = RESOURCES.filter((r) => model.status[r.key] === "warn").sort(
      (a, b) => model.load[b.key] - model.load[a.key]
    );
    const warning = !firstBroken ? warnList[0] : null;

    return RESOURCES.map((r) => {
      const st = model.status[r.key];
      const notAdded = PIECES.filter((p) => p.helps.includes(r.key) && !state.pieces[p.key]);
      const added = PIECES.filter((p) => p.helps.includes(r.key) && state.pieces[p.key]);
      const chips =
        notAdded
          .map(
            (p) =>
              `<button type="button" class="chip add" data-piece="${p.key}">＋ ${p.name}</button>`
          )
          .join("") +
        added.map((p) => `<span class="chip done">✓ ${p.name}</span>`).join("");

      const isFirst = firstBroken && firstBroken.key === r.key;
      const isWarning = warning && warning.key === r.key;
      const ribbon = isFirst
        ? '<p class="ribbon">Si rompe per primo</p>'
        : isWarning
        ? '<p class="ribbon" style="color:var(--warn)">Il prossimo a rompersi</p>'
        : "";

      const fixesTitle = isFirst
        ? "Aggiungi il pezzo giusto:"
        : st === "warn"
        ? "Pezzi che lo aiutano:"
        : "Pezzi che lo aiutano:";

      return `
        <article class="res-card ${st} ${isFirst ? "first" : ""}" style="--c:${r.color}">
          <div class="res-head">
            <span class="res-icon" aria-hidden="true">${r.icon}</span>
            <h3>${r.name}</h3>
            <span class="badge">${STATUS_LABEL[st]}</span>
          </div>
          ${ribbon}
          <p class="res-load"><strong>${fmt(model.load[r.key])}%</strong><span>carico</span></p>
          <div class="bar" role="presentation"><div class="bar-fill" style="width:${Math.min(
            model.load[r.key],
            100
          )}%"></div></div>
          <p class="res-nums">${fmt(model.work[r.key])} ${r.unit} su ${fmt(
        model.capacity[r.key]
      )} ${r.capUnit} di capacità</p>
          <p class="res-how">${r.how}</p>
          <div class="res-fixes">
            <p class="fixes-title">${fixesTitle}</p>
            <div class="chips">${
              chips || '<span class="chip none">Tutti i pezzi utili sono già attivi</span>'
            }</div>
          </div>
        </article>`;
    }).join("");
  }

  function renderVerdict(model) {
    const el = $("verdict");
    const broken = RESOURCES.filter((r) => model.status[r.key] === "broken").sort(
      (a, b) => model.load[b.key] - model.load[a.key]
    );
    const warn = RESOURCES.filter((r) => model.status[r.key] === "warn").sort(
      (a, b) => model.load[b.key] - model.load[a.key]
    );

    if (broken.length) {
      const first = broken[0];
      const fixes = PIECES.filter(
        (p) => p.helps.includes(first.key) && !state.pieces[p.key]
      ).map((p) => p.name);
      el.className = "verdict broken";
      el.innerHTML = `
        <p class="verdict-title">🔥 Si rompe per primo: ${first.name}</p>
        <p>${first.name} è al ${fmt(model.load[first.key])}% del suo limite: chiede ${fmt(
        model.work[first.key]
      )} ${first.unit} ma ne regge ${fmt(model.capacity[first.key])} ${first.capUnit}. ${
        fixes.length
          ? "Il pezzo giusto è: <strong>" + fixes.join(" oppure ") + "</strong>."
          : "Aggiungi gli altri pezzi utili."
      }</p>`;
    } else if (warn.length) {
      const w = warn[0];
      el.className = "verdict warn";
      el.innerHTML = `
        <p class="verdict-title">⚠️ Tutto regge, ma ${w.name} è al ${fmt(model.load[w.key])}%</p>
        <p>È vicino al limite: se gli utenti crescono ancora, sarà il primo a rompersi. Puoi aggiungere un pezzo adesso oppure continuare a trascinare il cursore.</p>`;
    } else if (state.users >= CFG.maxUsers && model.allAdded) {
      el.className = "verdict done";
      el.innerHTML = `
        <p class="verdict-title">🎉 Hai salvato il progetto!</p>
        <p>1.000.000 di utenti e tutte e quattro le risorse sotto il 100%. Hai usato tutti e sei i pezzi al momento giusto: ora il progetto virale regge.</p>`;
    } else {
      el.className = "verdict ok";
      el.innerHTML = `
        <p class="verdict-title">✅ Tutto regge</p>
        <p>Con ${fmt(state.users)} utenti nessuna risorsa è al limite. Continua ad aumentare gli utenti e guarda quando arriva il primo guasto.</p>`;
    }
  }

  function renderHint(model) {
    const el = $("nextHint");
    const anyBroken = RESOURCES.some((r) => model.status[r.key] === "broken");
    if (anyBroken) {
      el.textContent =
        "C'è un guasto da risolvere: guarda la scheda rossa e aggiungi il pezzo suggerito.";
      return;
    }

    const lo = Math.log10(Math.max(state.users * 1.02, CFG.minUsers));
    const hi = Math.log10(CFG.maxUsers);
    const STEPS = 260;
    let found = null;

    for (let i = 1; i <= STEPS; i++) {
      const n = Math.pow(10, lo + ((hi - lo) * i) / STEPS);
      const m = computeModel(n, state.pieces);
      const worst = RESOURCES.filter((r) => m.status[r.key] === "broken").sort(
        (a, b) => m.load[b.key] - m.load[a.key]
      )[0];
      if (worst) {
        found = { n, name: worst.name };
        break;
      }
    }

    if (found) {
      el.textContent = `Prossimo guasto: intorno a ${fmtUsers(
        found.n
      )} utenti si romperà ${found.name}.`;
    } else {
      el.textContent =
        "Con i pezzi di adesso regge fino a 1.000.000 di utenti. Se vuoi, prova a ricominciare da capo e aggiungerli uno alla volta.";
    }
  }

  function renderPieces() {
    $("pieces").innerHTML = PIECES.map((p) => {
      const added = !!state.pieces[p.key];
      const helpsNames = p.helps
        .map((k) => RESOURCES.find((r) => r.key === k).name)
        .join(", ");
      return `
        <article class="piece-card ${added ? "added" : ""}">
          <div class="piece-head">
            <span class="piece-icon" aria-hidden="true">${p.icon}</span>
            <h3>${p.name}</h3>
          </div>
          <p class="piece-sentence">${p.sentence}</p>
          <p class="piece-helps"><strong>Aiuta:</strong> ${helpsNames}. ${p.effect}</p>
          <button type="button" class="btn piece-btn ${added ? "done" : ""}" data-piece="${
        p.key
      }" ${added ? "disabled" : ""}>${added ? "✓ Già aggiunto" : "＋ Aggiungi " + p.name}</button>
        </article>`;
    }).join("");
  }

  function renderLegend(model) {
    $("legend").innerHTML = RESOURCES.map(
      (r) =>
        `<li><span class="dot" style="background:${r.color}"></span>${r.name} <strong>${fmt(
          model.load[r.key]
        )}%</strong></li>`
    ).join("");
  }

  /* ------------------------- Grafico ------------------------- */

  function drawChart() {
    const canvas = $("chart");
    const box = $("chartBox");
    if (!canvas || !box) return;
    const w = Math.max(box.clientWidth, 280);
    const h = w < 560 ? 250 : 330;
    const dpr = window.devicePixelRatio || 1;

    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";

    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const pad = { l: 46, r: 12, t: 14, b: 28 };
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;
    const yMax = 200;
    const xOf = (n) => pad.l + ((Math.log10(n) - 1) / 5) * pw;
    const yOf = (v) => pad.t + ph - (Math.min(Math.max(v, 0), yMax) / yMax) * ph;

    // Zona rossa sopra il 100%
    ctx.fillStyle = "rgba(239, 68, 68, 0.09)";
    ctx.fillRect(pad.l, pad.t, pw, yOf(100) - pad.t);

    // Griglia orizzontale e etichette %
    ctx.font = "11px 'Segoe UI', system-ui, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let v = 0; v <= 200; v += 50) {
      const y = yOf(v);
      ctx.strokeStyle = v === 100 ? "rgba(239, 68, 68, 0.75)" : "rgba(22, 24, 43, 0.08)";
      ctx.lineWidth = v === 100 ? 1.5 : 1;
      ctx.setLineDash(v === 100 ? [5, 4] : []);
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(pad.l + pw, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = v === 100 ? "#dc2626" : "#6b7290";
      ctx.fillText(v + "%", pad.l - 6, y);
    }

    // Etichette utenti (scala logaritmica)
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#6b7290";
    const ticks = [10, 100, 1000, 10000, 100000, 1000000];
    ticks.forEach((n) => {
      const x = xOf(n);
      ctx.strokeStyle = "rgba(22, 24, 43, 0.06)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, pad.t);
      ctx.lineTo(x, pad.t + ph);
      ctx.stroke();
      const label =
        n === 1000000 ? "1 M" : n >= 1000 ? n / 1000 + "k" : String(n);
      const tx = Math.min(Math.max(x, pad.l + 10), pad.l + pw - 10);
      ctx.fillText(label, tx, pad.t + ph + 7);
    });

    // Curve delle quattro risorse
    const SAMPLES = 160;
    RESOURCES.forEach((r) => {
      ctx.beginPath();
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 2.4;
      ctx.lineJoin = "round";
      for (let i = 0; i <= SAMPLES; i++) {
        const n = Math.pow(10, 1 + (5 * i) / SAMPLES);
        const m = computeModel(n, state.pieces);
        const px = xOf(n);
        const py = yOf(m.load[r.key]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    });

    // Indicatore del valore attuale
    const model = computeModel(state.users, state.pieces);
    const cx = xOf(state.users);
    ctx.strokeStyle = "rgba(22, 24, 43, 0.35)";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(cx, pad.t);
    ctx.lineTo(cx, pad.t + ph);
    ctx.stroke();
    ctx.setLineDash([]);

    RESOURCES.forEach((r) => {
      const py = yOf(Math.min(model.load[r.key], yMax));
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(cx, py, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = r.color;
      ctx.beginPath();
      ctx.arc(cx, py, 3.4, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  /* ------------------------- Aggiornamento ------------------------- */

  function update() {
    const model = computeModel(state.users, state.pieces);
    $("usersValue").textContent = nf0.format(state.users);
    $("resources").innerHTML = buildResources(model);
    renderVerdict(model);
    renderHint(model);
    renderPieces();
    renderLegend(model);
    drawChart();
  }

  function setUsers(n) {
    const users = Math.min(Math.max(Math.round(n), CFG.minUsers), CFG.maxUsers);
    state.users = users;
    const slider = $("users");
    slider.value = String(usersToSlider(users));
    update();
  }

  function reset() {
    state.pieces = {};
    savePieces();
    setUsers(CFG.minUsers);
  }

  /* ------------------------- Eventi ------------------------- */

  function init() {
    const slider = $("users");
    slider.value = String(usersToSlider(state.users));

    slider.addEventListener("input", () => {
      state.users = sliderToUsers(Number(slider.value));
      update();
    });

    document.addEventListener("click", (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;

      const pieceBtn = target.closest("[data-piece]");
      if (pieceBtn && !pieceBtn.disabled) {
        addPiece(pieceBtn.dataset.piece);
        return;
      }

      const userBtn = target.closest("[data-users]");
      if (userBtn) {
        setUsers(Number(userBtn.dataset.users));
        return;
      }

      if (target.closest("#resetBtn")) reset();
    });

    let resizeTimer = null;
    window.addEventListener("resize", () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(drawChart, 120);
    });

    update();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
