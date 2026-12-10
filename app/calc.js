/* ---------- calculadora: impressão de grande formato e vinil de recorte ----------
   O papel / vinil gasta-se sempre pela largura total do rolo. Valores base editáveis em «Editar custos e margem». */

const CX_FORMATS = [ // lado curto × lado longo (m)
  { k: "A3", s: 0.297, g: 0.420 }, { k: "A2", s: 0.420, g: 0.594 }, { k: "A1", s: 0.594, g: 0.841 }, { k: "A0", s: 0.841, g: 1.189 },
];
const CX_PROFILES = [["photo", "Fotográfica / cartaz"], ["cad_color", "Plantas a cores"], ["cad_bw", "Plantas a preto"]];

const CX_DEF = {
  photo: { margin: 0.55, waste: 0.10, ink: 4, machine: 0.5, time_fixed_min: 10, time_per_m2_min: 0, labour_hour: 18, fixed_cost: 2, min_price: 0, round_step: 0.5, edge_m: 0.10, gap_m: 0.02 },
  cad_color: { mode: "format", margin: 0.80, waste: 0.10, ink: 0.5, machine: 0.5, time_fixed_min: 0, time_per_m2_min: 0, labour_hour: 18, fixed_cost: 0, min_price: 0, round_step: 0.05, edge_m: 0.10, gap_m: 0.02,
    prices: { A0: 11.5, A1: 8.5, A2: 6.5, A3: 2.3 } },
  cad_bw: { mode: "format", margin: 0.35, waste: 0.10, ink: 0.10, machine: 0.5, time_fixed_min: 0, time_per_m2_min: 0, labour_hour: 18, fixed_cost: 0, min_price: 0, round_step: 0.05, edge_m: 0.10, gap_m: 0.02,
    prices: { A0: 2.5, A1: 1.45, A2: 1.05, A3: 1.1 } },
  labour: { hour: 25 },
  /* Impressão a cor por folha (preço do Vendus, sem IVA): preço da frente por gramagem; frente e verso = 2× a frente. */
  sheets: { A3: { 120: 0.30, 170: 1.10, 250: 1.68, 300: 1.90, 350: 2.00 }, A4: { 90: 0.14, 100: 0.15, 170: 0.40, 250: 0.80, 300: 0.90 },
            A5: { 170: 0.38, 250: 0.42 }, A6: { 300: 0.30 } },
  ref_rolls: {},
  cards: { corners_per_1000: 20, tiers: [{ q: 100, f: 15, b: 25 }, { q: 250, f: 25, b: 40 }, { q: 500, f: 40, b: 55 }, { q: 1000, f: 60, b: 75 }] },
  flyer_a6: { tiers: [{ q: 100, f: 10, b: 15 }, { q: 250, f: 15, b: 25 }, { q: 500, f: 25, b: 40 }, { q: 1000, f: 40, b: 75 }] },
  flyer_a5: { tiers: [{ q: 100, f: 20, b: 30 }, { q: 250, f: 30, b: 50 }, { q: 500, f: 50, b: 80 }, { q: 1000, f: 80, b: 150 }] },
  vinyl: { margin: 0.60, waste: 0.05, edge_m: 0.20, gap_m: 0.02, cut: 0.10, tape_waste: 0.05, time_fixed_min: 10, time_per_m2_min: 5, labour_hour: 18, fixed_cost: 2, round_step: 0.5 },
};

/* junta os valores guardados com os valores base (e aproveita as definições da versão antiga, que eram planas) */
function cxNormalize(stored) {
  const st = stored && typeof stored === "object" ? stored : {};
  const out = JSON.parse(JSON.stringify(CX_DEF));
  for (const k of Object.keys(CX_DEF.photo)) if (typeof st[k] === "number") out.photo[k] = st[k];
  for (const key of ["photo", "cad_color", "cad_bw", "vinyl"]) {
    const src = st[key] || {};
    for (const k of Object.keys(out[key])) {
      if (k === "prices") { for (const f of Object.keys(out[key].prices)) if (src.prices && typeof src.prices[f] === "number") out[key].prices[f] = src.prices[f]; }
      else if (k === "mode") { if (src.mode === "format" || src.mode === "margin") out[key].mode = src.mode; }
      else if (typeof src[k] === "number") out[key][k] = src[k];
    }
  }
  for (const key of ["cards", "flyer_a6", "flyer_a5"]) {
    const c = st[key]; if (!c || typeof c !== "object") continue;
    if (key === "cards" && typeof c.corners_per_1000 === "number") out.cards.corners_per_1000 = c.corners_per_1000;
    if (Array.isArray(c.tiers)) out[key].tiers = out[key].tiers.map((t) => { const o = c.tiers.find((x) => x && x.q === t.q) || {}; return { q: t.q, f: typeof o.f === "number" ? o.f : t.f, b: typeof o.b === "number" ? o.b : t.b }; });
  }
  if (st.sheets && typeof st.sheets === "object") {
    for (const f of Object.keys(out.sheets)) for (const g of Object.keys(out.sheets[f])) {
      const v = st.sheets[f] && st.sheets[f][g]; if (typeof v === "number" && v >= 0) out.sheets[f][g] = v;
    }
  }
  if (st.labour && typeof st.labour.hour === "number" && st.labour.hour >= 0) out.labour.hour = st.labour.hour;
  if (st.ref_rolls && typeof st.ref_rolls === "object") out.ref_rolls = { ...st.ref_rolls };
  return out;
}

/* ---------- motor de cálculo (puro) ---------- */
function cxFit(rollW, w, l, copies, p, rotate) {
  const tries = rotate ? [[w, l], [l, w]] : [[w, l]];
  let best = null;
  for (const [ww, ll] of tries) {
    if (!(ww > 0) || !(ll > 0) || ww > rollW) continue;
    const per = Math.max(1, Math.floor(rollW / ww + 1e-6)), rows = Math.ceil(copies / per);
    const len = (rows * ll + Math.max(rows - 1, 0) * p.gap_m + p.edge_m) * (1 + p.waste);
    if (!best || len < best.len) best = { per, rows, len, w: ww, l: ll, rotated: ww !== w || ll !== l };
  }
  return best;
}
const cxRollM2 = (r) => (Number(r.width_m) * Number(r.length_m) > 0 ? r.price_cents / 100 / (Number(r.width_m) * Number(r.length_m)) : 0);
const cxRoundUp = (x, step) => (step > 0 ? Math.ceil(x / step - 1e-9) * step : x);

/* referência: guardada, ou o rolo «CAD A0» / «CAD A1» pelo nome */
function cxRefRoll(S, k, rolls) {
  const id = S.ref_rolls[k];
  const byId = id != null ? rolls.find((r) => r.id === Number(id)) : null;
  if (byId) return byId;
  const pre = k === "A0" ? "CAD A0" : "CAD A1";
  return rolls.find((r) => r.name.startsWith(pre)) || null;
}

function cxPrint(S, profile, mode, roll, rolls, w, l, copies, extra, fmtKey) {
  const p = S[profile], rotate = profile !== "photo";
  if (mode === "format") { const F = CX_FORMATS.find((x) => x.k === fmtKey) || CX_FORMATS[3]; w = F.s; l = F.g; }
  const f = cxFit(Number(roll.width_m), w, l, copies, p, rotate);
  if (!f) return { error: "wide" };
  const rollW = Number(roll.width_m), printed = w * l * copies;
  const parts = {
    paper: f.len * rollW * cxRollM2(roll), ink: printed * (1 + p.waste) * p.ink, machine: printed * (1 + p.waste) * p.machine,
    labour: (p.time_fixed_min + p.time_per_m2_min * printed) / 60 * p.labour_hour, fixed: p.fixed_cost + extra,
  };
  const cost = parts.paper + parts.ink + parts.machine + parts.labour + parts.fixed;
  const base = { fit: f, printed, parts, cost, copies };
  if (mode === "format") {
    const fm = { k: fmtKey in p.prices ? fmtKey : "A0" };
    const unit = p.prices[fm.k];
    const ref = cxRefRoll(S, fm.k, rolls);
    let adjust = 0, noRef = !ref, refFail = false;
    if (ref) {
      const fr = cxFit(Number(ref.width_m), w, l, copies, p, true);
      if (fr) adjust = f.len * rollW * cxRollM2(roll) - fr.len * Number(ref.width_m) * cxRollM2(ref); else refFail = true;
    }
    const raw = unit * copies + adjust + extra;
    const final = cxRoundUp(raw, p.round_step);
    return { ...base, mode, fm, unit, ref, adjust, noRef, refFail, final, profit: final - cost, realMargin: final > 0 ? (final - cost) / final : 0,
      perCopy: final / copies, perM2: printed > 0 ? final / printed : 0 };
  }
  const calc = p.margin >= 1 ? 0 : cost / (1 - p.margin);
  const rounded = cxRoundUp(calc, p.round_step);
  const final = Math.max(p.min_price, rounded);
  return { ...base, mode, calc, rounded, minApplied: p.min_price > 0 && rounded < p.min_price, final, profit: final - cost,
    realMargin: final > 0 ? (final - cost) / final : 0, perCopy: final / copies, perM2: printed > 0 ? final / printed : 0 };
}

function cxVinyl(S, lines, tape, extra) {
  const v = S.vinyl; const out = { lines: [], vinylCost: 0, area: 0, errors: [] };
  for (const ln of lines) {
    const area = ln.w * ln.l * ln.copies; out.area += area;
    const f = cxFit(Number(ln.vinyl.width_m), ln.w, ln.l, ln.copies, v, true);
    if (!f) { out.errors.push(`«${ln.vinyl.name}» (${numText(ln.vinyl.width_m, 3)} m) não comporta um trabalho de ${numText(ln.w, 3)} × ${numText(ln.l, 3)} m.`); continue; }
    const cost = f.len * Number(ln.vinyl.width_m) * ln.vinyl.cost_m2_cents / 100;
    out.vinylCost += cost; out.lines.push({ ln, f, cost, area });
  }
  if (out.errors.length) return out;
  const tapePerM2 = tape ? cxRollM2(tape) : 0;
  out.tapeCost = tape ? out.area * (1 + v.tape_waste) * tapePerM2 : 0;
  out.tapeNarrow = tape ? lines.some((ln) => Math.min(ln.w, ln.l) > Number(tape.width_m)) : false;
  out.cut = out.area * v.cut;
  out.labour = (v.time_fixed_min + v.time_per_m2_min * out.area) / 60 * v.labour_hour;
  out.fixed = v.fixed_cost + extra;
  out.cost = out.vinylCost + out.tapeCost + out.cut + out.labour + out.fixed;
  out.calc = v.margin >= 1 ? 0 : out.cost / (1 - v.margin);
  out.final = cxRoundUp(out.calc, v.round_step);
  out.profit = out.final - out.cost; out.realMargin = out.final > 0 ? out.profit / out.final : 0;
  out.perM2 = out.area > 0 ? out.final / out.area : 0;
  return out;
}

/* cartões de visita: tabela fixa; fora da tabela usa o preço por unidade do escalão mais baixo (nunca passa o preço do escalão seguinte) */
function cxCards(S, sides, qty, corners, prod = "cards") {
  const C = S[prod], tiers = C.tiers.slice().sort((a, b) => a.q - b.q), key = sides === "fb" ? "b" : "f";
  qty = Math.round(qty);
  let lower = tiers[0];
  for (const t of tiers) if (t.q <= qty) lower = t;
  const next = tiers.find((t) => t.q > qty);
  let base = (lower[key] / lower.q) * qty;
  if (next && qty > lower.q) base = Math.min(base, next[key]);
  if (qty === lower.q) base = lower[key];
  base = Math.round(base * 100) / 100;
  const corn = corners && C.corners_per_1000 ? Math.round((C.corners_per_1000 * qty / 1000) * 100) / 100 : 0;
  const total = Math.round((base + corn) * 100) / 100;
  return { base, corners: corn, total, perCard: total / qty };
}

/* guardar no catálogo: cria o item ou atualiza o preço se já existir um com o mesmo nome */
async function cxSaveToCatalog(name, category, cents) {
  const r = await run(async () => {
    const items = await API.catalog(false);
    const found = items.find((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (found) { await API.save("catalog_items", { ...found, unit_price_cents: cents, category }); return "atualizado"; }
    await API.save("catalog_items", { name, category, unit: "un", unit_price_cents: cents, vat_rate: 0, active: true });
    return "criado";
  });
  if (r.ok) toast(r.value === "criado" ? `Guardado no catálogo: ${name}` : `Preço atualizado no catálogo: ${name}`);
}
function cxSaveButton() {
  const cur = { v: null };
  const b = btn("Guardar no catálogo", async () => { if (cur.v) await cxSaveToCatalog(cur.v.name, cur.v.category, cur.v.cents); });
  b.disabled = true;
  return { el: h("div", { class: "toolbar" }, b), set: (v) => { cur.v = v; b.disabled = !v; b.title = v ? `${v.name} · ${cxEur(v.cents / 100)}` : ""; } };
}

const cxEur = (x) => eur(Math.round(x * 100));
const cxM2 = (x) => `${numText(x, 3)} m²`;
const cxM = (x) => `${numText(x, 3)} m`;

/* ---------- gerir listas (rolos, vinis, fitas) ---------- */
function cxManager({ title, intro, load, table: build, edit, removeTable, newText, emptyText }) {
  const host = h("div");
  const draw = async () => {
    const r = await run(load); if (!r.ok) return;
    clear(host).append(table(build.headers, r.value.map((x) => ({
      onClick: async () => { if (await edit(x)) draw(); },
      cells: [...build.cells(x), { node: btn("Apagar", async () => {
        if (await confirmDialog("Apagar", `Apagar «${x.name}»?`, { yes: "Apagar", danger: true }) && (await run(() => API.remove(removeTable, x.id))).ok) draw();
      }, "danger") }],
    })), { empty: emptyText }));
  };
  return (async () => {
    await draw();
    await openModal({
      title, wide: true,
      body: (close) => h("div", { class: "modal-body" }, h("p", { class: "muted" }, intro), host,
        h("div", { class: "modal-foot" }, btn(newText, async () => { if (await edit(null)) draw(); }, "primary"), h("div", { class: "spacer" }), btn("Fechar", () => close()))),
    });
  })();
}

function cxEditRecord({ table: tbl, item, titles, fields, defaults, validate }) {
  return formDialog({
    title: item ? titles[1] : titles[0], required: ["name"], values: item ? { ...item } : defaults, validate, fields,
    onDelete: item ? () => confirmDialog("Apagar", `Apagar «${item.name}»?`, { yes: "Apagar", danger: true }) : null,
  }).then(async (vals) => {
    if (!vals) return false;
    if (vals === DELETE) return (await run(() => API.remove(tbl, item.id))).ok;
    return (await run(() => API.save(tbl, item ? { id: item.id, ...vals } : vals))).ok;
  });
}
const cxPos = (v, what) => (!(v > 0) ? `${what} tem de ser maior que 0.` : null);

const editRoll = (roll) => cxEditRecord({
  table: "rolls", item: roll, titles: ["Novo rolo", "Editar rolo"], defaults: { width_m: 0.914, length_m: 30, price_cents: 0 },
  validate: (v) => cxPos(v.width_m, "A largura") || cxPos(v.length_m, "O comprimento"),
  fields: [
    { key: "name", label: "Nome (ex.: A0 · Papel mate)" }, { key: "width_m", label: "Largura do rolo (m)", type: "number", dec: 3 },
    { key: "length_m", label: "Comprimento do rolo (m)", type: "number", dec: 2 }, { key: "price_cents", label: "Preço do rolo (€, s/ IVA)", type: "money" },
    { key: "notes", label: "Notas", type: "textarea" }],
});
const editVinyl = (item) => cxEditRecord({
  table: "vinyls", item, titles: ["Novo vinil", "Editar vinil"], defaults: { width_m: 0.61, cost_m2_cents: 0 },
  validate: (v) => cxPos(v.width_m, "A largura"),
  fields: [
    { key: "name", label: "Nome / cor (ex.: Preto mate)" }, { key: "width_m", label: "Largura do vinil (m)", type: "number", dec: 3 },
    { key: "cost_m2_cents", label: "Custo por m² (€, s/ IVA)", type: "money" }, { key: "notes", label: "Notas", type: "textarea" }],
});
const editTape = (item) => cxEditRecord({
  table: "tapes", item, titles: ["Nova fita de transferência", "Editar fita de transferência"], defaults: { width_m: 0.3, length_m: 50, price_cents: 0 },
  validate: (v) => cxPos(v.width_m, "A largura") || cxPos(v.length_m, "O comprimento"),
  fields: [
    { key: "name", label: "Nome (ex.: Fita 30 cm)" }, { key: "width_m", label: "Largura do rolo (m)", type: "number", dec: 3 },
    { key: "length_m", label: "Comprimento do rolo (m)", type: "number", dec: 2 }, { key: "price_cents", label: "Preço do rolo (€, s/ IVA)", type: "money" },
    { key: "notes", label: "Notas", type: "textarea" }],
});

const manageRolls = () => cxManager({
  title: "Rolos e materiais", newText: "+ Novo rolo", removeTable: "rolls", edit: editRoll, load: () => API.rolls(), emptyText: "Ainda não há rolos. Crie o primeiro com «+ Novo rolo».",
  intro: "Clique num rolo para o editar. O custo do papel por m² calcula-se a partir do preço, da largura e do comprimento do rolo.",
  table: { headers: ["Rolo", { t: "Largura", r: true }, { t: "Comprimento", r: true }, { t: "Preço", r: true }, { t: "€/m²", r: true }, ""],
    cells: (x) => [{ t: x.name, b: true }, { t: cxM(x.width_m), r: true }, { t: `${numText(x.length_m)} m`, r: true }, moneyCell(x.price_cents), { t: cxEur(cxRollM2(x)), r: true }] },
});
const manageVinyls = () => cxManager({
  title: "Vinis de recorte", newText: "+ Novo vinil", removeTable: "vinyls", edit: editVinyl, load: () => API.vinyls(), emptyText: "Ainda não há vinis. Crie o primeiro com «+ Novo vinil».",
  intro: "Cada vinil tem a sua largura e o custo por m². Pode ter o mesmo vinil em larguras diferentes, ou cores com preços diferentes.",
  table: { headers: ["Vinil", { t: "Largura", r: true }, { t: "Custo por m²", r: true }, ""],
    cells: (x) => [{ t: x.name, b: true }, { t: cxM(x.width_m), r: true }, moneyCell(x.cost_m2_cents)] },
});
const manageTapes = () => cxManager({
  title: "Fitas de transferência", newText: "+ Nova fita", removeTable: "tapes", edit: editTape, load: () => API.tapes(), emptyText: "Ainda não há fitas. Crie a primeira com «+ Nova fita».",
  intro: "O custo por m² calcula-se a partir do preço, da largura e do comprimento do rolo da fita.",
  table: { headers: ["Fita", { t: "Largura", r: true }, { t: "Comprimento", r: true }, { t: "Preço", r: true }, { t: "€/m²", r: true }, ""],
    cells: (x) => [{ t: x.name, b: true }, { t: cxM(x.width_m), r: true }, { t: `${numText(x.length_m)} m`, r: true }, moneyCell(x.price_cents), { t: cxEur(cxRollM2(x)), r: true }] },
});

/* ---------- editar custos e margem ---------- */
const CX_BASE_FIELDS = [
  { k: "margin", t: "Margem pretendida (%)", pct: true }, { k: "waste", t: "Desperdício / testes (%)", pct: true },
  { k: "ink", t: "Tinta (€/m²)" }, { k: "machine", t: "Máquina / manutenção (€/m²)" },
  { k: "time_fixed_min", t: "Tempo fixo por trabalho (min)" }, { k: "time_per_m2_min", t: "Tempo extra por m² (min)" },
  { k: "labour_hour", t: "Mão de obra (€/hora)" }, { k: "fixed_cost", t: "Custos fixos por trabalho (€)" },
  { k: "min_price", t: "Preço mínimo por trabalho (€, 0 = sem mínimo)" }, { k: "round_step", t: "Arredondar preço para cima a (€, 0 = não)" },
  { k: "edge_m", t: "Sobra de rolo no início/fim (m)" }, { k: "gap_m", t: "Espaço entre filas de cópias (m)" },
];
const CX_VINYL_FIELDS = [
  { k: "margin", t: "Margem pretendida (%)", pct: true }, { k: "waste", t: "Desperdício para testes e erros (%)", pct: true },
  { k: "edge_m", t: "Sobra de vinil por linha (m): corte final" }, { k: "gap_m", t: "Espaço entre filas de peças (m)" },
  { k: "cut", t: "Corte: máquina / desgaste (€/m²)" }, { k: "tape_waste", t: "Desperdício da fita de transferência (%)", pct: true },
  { k: "time_fixed_min", t: "Tempo de base por trabalho (min)" }, { k: "time_per_m2_min", t: "Tempo extra por m² (min)" },
  { k: "labour_hour", t: "Mão de obra (€/hora)" }, { k: "fixed_cost", t: "Custos fixos por trabalho (€)" },
  { k: "round_step", t: "Arredondar preço para cima a (€, 0 = não)" },
];
const cxNum = (f, v) => (f.pct ? Math.round(v * 100000) / 1000 : v);
const cxBad = (vals, fields) => {
  for (const f of fields) if (vals[f.key] == null || vals[f.key] < 0) return `«${f.label}»: indique um valor igual ou superior a 0.`;
  return null;
};

async function cxEditSettings(S, which, rolls) {
  const isVinyl = which === "vinyl", plant = which === "cad_color" || which === "cad_bw";
  const src = isVinyl ? CX_VINYL_FIELDS : CX_BASE_FIELDS, p = S[which];
  const values = {}, fields = [];
  for (const f of src) { values[f.k] = cxNum(f, p[f.k]); fields.push({ key: f.k, label: f.t, type: "number", dec: 3 }); }
  if (plant) {
    values.mode = p.mode;
    fields.unshift({ key: "mode", label: "Cálculo por defeito", type: "select", options: [{ label: "Por tabela de formato", value: "format" }, { label: "Por custo + margem", value: "margin" }] });
    for (const f of CX_FORMATS.slice().reverse()) { values["price_" + f.k] = p.prices[f.k]; fields.push({ key: "price_" + f.k, label: `Preço ${f.k} (€, s/ IVA)`, type: "number", dec: 2 }); }
    for (const f of CX_FORMATS.slice().reverse()) {
      const ref = cxRefRoll(S, f.k, rolls); values["ref_" + f.k] = ref ? ref.id : null;
      fields.push({ key: "ref_" + f.k, label: `Rolo de referência de ${f.k}`, type: "select", none: "— sem referência (sem ajuste)", options: rolls.map((r) => ({ label: r.name, value: r.id })) });
    }
  }
  const title = isVinyl ? "Custos e margem — vinil de recorte" : `Custos e margem — ${CX_PROFILES.find((x) => x[0] === which)[1]}`;
  const vals = await formDialog({
    title, wide: true, values, fields, ok: "Guardar",
    intro: plant ? "Preços por formato e rolo de referência (cálculo por tabela) e bases do cálculo por custo + margem. Ficam guardados para os dois." : "Alterações valem para todos os cálculos futuros e ficam guardadas para os dois.",
    validate: (v) => {
      const bad = cxBad(v, src.map((f) => ({ key: f.k, label: f.t }))) || (plant ? cxBad(v, [...CX_FORMATS.map((f) => ({ key: "price_" + f.k, label: `Preço ${f.k}` }))]) : null);
      return bad || (v.margin >= 100 ? "A margem tem de ser inferior a 100%." : v.waste >= 100 ? "O desperdício tem de ser inferior a 100%." : null);
    },
  });
  if (!vals) return false;
  const next = JSON.parse(JSON.stringify(S)); const q = next[which];
  for (const f of src) q[f.k] = f.pct ? vals[f.k] / 100 : vals[f.k];
  if (plant) {
    q.mode = vals.mode;
    for (const f of CX_FORMATS) { q.prices[f.k] = vals["price_" + f.k]; if (vals["ref_" + f.k] != null) next.ref_rolls[f.k] = vals["ref_" + f.k]; else delete next.ref_rolls[f.k]; }
  }
  const r = await run(() => API.saveCalcSettings(next));
  if (r.ok) toast("Custos e margem guardados.");
  return r.ok;
}

async function cxEditCards(S, prod = "cards", what = "cartões de visita") {
  const C = S[prod], hasCorners = prod === "cards", values = hasCorners ? { corners: C.corners_per_1000 } : {}, fields = [];
  for (const t of C.tiers) { values["f" + t.q] = t.f; values["b" + t.q] = t.b; }
  for (const t of C.tiers) {
    fields.push({ key: "f" + t.q, label: `Pack ${t.q} · Frente (€)`, type: "number", dec: 2 }, { key: "b" + t.q, label: `Pack ${t.q} · Frente e Verso (€)`, type: "number", dec: 2 });
  }
  if (hasCorners) fields.push({ key: "corners", label: "Cantos redondos: acréscimo no pack de 1000 (€)", type: "number", dec: 2 });
  const vals = await formDialog({
    title: `Preços — ${what}`, wide: true, values, fields, ok: "Guardar",
    intro: "Preços do pack, sem IVA. Quantidades fora da tabela usam o preço por unidade do escalão mais baixo, sem passar o preço do escalão seguinte.",
    validate: (v) => cxBad(v, fields.map((f) => ({ key: f.key, label: f.label }))),
  });
  if (!vals) return false;
  const next = JSON.parse(JSON.stringify(S));
  if (hasCorners) next.cards.corners_per_1000 = vals.corners;
  next[prod].tiers = C.tiers.map((t) => ({ q: t.q, f: vals["f" + t.q], b: vals["b" + t.q] }));
  const r = await run(() => API.saveCalcSettings(next));
  if (r.ok) toast("Preços guardados.");
  return r.ok;
}

/* ---------- folhas A3–A6 (impressão a cor, preço por folha) ---------- */
async function cxEditSheets(S) {
  const values = {}, fields = [];
  for (const f of Object.keys(S.sheets)) for (const g of Object.keys(S.sheets[f])) {
    values[`${f}_${g}`] = S.sheets[f][g];
    fields.push({ key: `${f}_${g}`, label: `${f} · ${g} g · Frente (€)`, type: "number", dec: 2 });
  }
  const vals = await formDialog({
    title: "Preços — impressão A3 a A6", wide: true, values, fields, ok: "Guardar",
    intro: "Preço por folha da frente, sem IVA. O frente e verso é sempre 2× a frente.",
    validate: (v) => cxBad(v, fields.map((f) => ({ key: f.key, label: f.label }))),
  });
  if (!vals) return false;
  const next = JSON.parse(JSON.stringify(S));
  for (const f of Object.keys(next.sheets)) for (const g of Object.keys(next.sheets[f])) next.sheets[f][g] = vals[`${f}_${g}`];
  const r = await run(() => API.saveCalcSettings(next));
  if (r.ok) toast("Preços guardados.");
  return r.ok;
}

/* ---------- mão de obra: horas × valor/hora × trabalhadores (+ extra opcional) ---------- */
async function cxEditLabour(S) {
  const vals = await formDialog({
    title: "Valor por hora — mão de obra", values: { hour: S.labour.hour }, ok: "Guardar", required: ["hour"],
    intro: "Valor por hora, sem IVA, que a calculadora propõe por defeito.",
    fields: [{ key: "hour", label: "Valor por hora (€)", type: "number", dec: 2 }],
    validate: (v) => (typeof v.hour === "number" && v.hour >= 0 ? null : "Indique um valor por hora válido."),
  });
  if (!vals) return false;
  const next = JSON.parse(JSON.stringify(S)); next.labour = { hour: vals.hour };
  const r = await run(() => API.saveCalcSettings(next));
  if (r.ok) toast("Valor por hora guardado.");
  return r.ok;
}
function cxLabourTab(body, S) {
  if (cxState.lrate == null) cxState.lrate = numText(S.labour.hour, 2);
  const out = h("div", { class: "calc-out" }), sv = cxSaveButton();
  const mk = (key, extra) => h("input", { type: "text", inputMode: "decimal", value: cxState[key], autocomplete: "off", ...extra, oninput: (e) => { cxState[key] = e.target.value; update(); } });
  const hours = mk("lhours", { placeholder: "ex.: 3 ou 1,5" }), rate = mk("lrate"), workers = mk("lworkers", { inputMode: "numeric" }), extra = mk("lextra", { placeholder: "0,00" });
  function update() {
    clear(out); sv.set(null);
    const hr = cxNumIn(hours.value), rt = cxNumIn(rate.value), wk = Math.round(cxNumIn(workers.value)), ex = cxNumIn(extra.value);
    if (!(hr > 0)) { out.append(h("p", { class: "muted" }, "Indique as horas de trabalho.")); return; }
    if (!(wk >= 1)) { out.append(h("p", { class: "muted" }, "Indique o número de trabalhadores (pelo menos 1).")); return; }
    const labour = Math.round(hr * rt * wk * 100) / 100, total = Math.round((labour + ex) * 100) / 100;
    out.append(h("div", { class: "calc-final" }, h("span", {}, "PREÇO FINAL (sem IVA)"), h("b", {}, cxEur(total))),
      cxLine(`${numText(hr, 2)} h × ${cxEur(rt)} × ${wk} ${wk === 1 ? "trabalhador" : "trabalhadores"}`, cxEur(labour)));
    if (ex > 0) out.append(cxLine("Extra", cxEur(ex)));
    sv.set({ name: `Mão de Obra - ${numText(hr, 2)} h - ${wk} ${wk === 1 ? "trabalhador" : "trabalhadores"}${ex > 0 ? " + extra" : ""}`, category: "mao de obra", cents: Math.round(total * 100) });
  }
  body.append(h("div", { class: "calc-grid" },
    h("div", { class: "card" }, h("h2", { class: "serif" }, "Mão de obra"), cxField("Horas de trabalho", hours), cxField("Valor por hora (€)", rate),
      cxField("Nº de trabalhadores", workers), cxField("Extra (€, opcional)", extra, "Deslocação, material, etc.")),
    h("div", { class: "card" }, h("h2", { class: "serif" }, "Preço"), out, sv.el)));
  update();
}

/* ---------- página ---------- */
const cxState = { tab: "print", profile: "photo", mode: null, fmt: "A0", rollId: null, w: "", l: "", copies: "1", extra: "", tapeId: "", vextra: "", csides: "f", fsize: "a6", shfmt: "A4", shgram: "170", shsides: "f", shqty: "1", fsides: "f", fqty: "250", cqty: "250", lhours: "", lrate: null, lworkers: "1", lextra: "", ccorners: false, vlines: [{ vinylId: null, w: "", l: "", copies: "1" }] };
const cxLine = (lab, val, strong) => h("div", { class: "calc-line" + (strong ? " strong" : "") }, h("span", {}, lab), h("b", {}, val));
const cxNumIn = (txt) => { try { return Math.max(0, parseNumber(txt)); } catch { return 0; } };
const cxField = (lab, el, hint) => h("label", { class: "field block" }, h("span", { class: "lab" }, lab), el, hint ? h("span", { class: "muted small" }, hint) : null);

async function pageCalc(root) {
  const load = await run(async () => ({ rolls: await API.rolls(), vinyls: await API.vinyls(), tapes: await API.tapes(), s: await API.calcSettings() }));
  if (!load.ok) return;
  const { rolls, vinyls, tapes } = load.value; const S = cxNormalize(load.value.s);
  const tabs = h("div", { class: "tabs" }, [["print", "Impressão"], ["vinyl", "Vinil de recorte"], ["cards", "Cartões de visita"], ["flyers", "Flyers"], ["sheets", "Folhas A3–A6"], ["labour", "Mão de obra"]].map(([k, t]) =>
    h("button", { type: "button", class: "tab" + (cxState.tab === k ? " on" : ""), onclick: () => { cxState.tab = k; refresh(); } }, t)));

  const body = h("div");
  const actions = cxState.tab === "print"
    ? [["Editar custos e margem", async () => { if (await cxEditSettings(S, cxState.profile, rolls)) refresh(); }], ["Gerir rolos", async () => { await manageRolls(); refresh(); }]]
    : cxState.tab === "cards"
    ? [["Editar preços", async () => { if (await cxEditCards(S)) refresh(); }]]
    : cxState.tab === "flyers"
    ? [["Editar preços", async () => { const k = cxState.fsize === "a5" ? "flyer_a5" : "flyer_a6"; if (await cxEditCards(S, k, `flyers ${cxState.fsize === "a5" ? "A5" : "A6"}`)) refresh(); }]]
    : cxState.tab === "sheets"
    ? [["Editar preços", async () => { if (await cxEditSheets(S)) refresh(); }]]
    : cxState.tab === "labour"
    ? [["Editar valor por hora", async () => { if (await cxEditLabour(S)) { cxState.lrate = null; refresh(); } }]]
    : [["Editar custos e margem", async () => { if (await cxEditSettings(S, "vinyl", rolls)) refresh(); }], ["Gerir vinis", async () => { await manageVinyls(); refresh(); }], ["Gerir fitas", async () => { await manageTapes(); refresh(); }]];
  root.append(pageHeader("Calculadora", moreMenu(actions, { title: "Definições da calculadora", text: "Definições" })), tabs, body);
  if (cxState.tab === "print") cxPrintTab(body, S, rolls); else if (cxState.tab === "cards") cxCardsTab(body, S); else if (cxState.tab === "flyers") cxFlyersTab(body, S); else if (cxState.tab === "sheets") cxSheetsTab(body, S); else if (cxState.tab === "labour") cxLabourTab(body, S); else cxVinylTab(body, S, vinyls, tapes);
}

function cxPrintTab(body, S, rolls) {
  if (!rolls.find((r) => r.id === cxState.rollId)) cxState.rollId = rolls[0] ? rolls[0].id : null;
  const plant = cxState.profile !== "photo";
  const mode = plant ? (cxState.mode || S[cxState.profile].mode) : "margin";

  const profSel = h("select", {}, CX_PROFILES.map(([k, t]) => h("option", { value: k }, t))); profSel.value = cxState.profile;
  profSel.addEventListener("change", () => { cxState.profile = profSel.value; cxState.mode = null; refresh(); });
  const modeSel = plant ? h("select", {}, [["format", "Por tabela de formato"], ["margin", "Por custo + margem"]].map(([k, t]) => h("option", { value: k }, t))) : null;
  if (modeSel) { modeSel.value = mode; modeSel.addEventListener("change", () => { cxState.mode = modeSel.value; refresh(); }); }
  const rollSel = h("select", {}, rolls.map((r) => h("option", { value: r.id }, r.name)));
  if (cxState.rollId != null) rollSel.value = String(cxState.rollId);
  rollSel.addEventListener("change", () => { cxState.rollId = Number(rollSel.value); update(); });
  const inp = (key, ph) => h("input", { type: "text", inputMode: "decimal", placeholder: ph, value: cxState[key], autocomplete: "off", oninput: (e) => { cxState[key] = e.target.value; update(); } });
  const fW = inp("w", "ex.: 0,8"), fL = inp("l", "ex.: 1"), fC = inp("copies", "1"), fE = inp("extra", "0,00");
  const byFormat = plant && mode === "format";
  const fmtSel = byFormat ? h("select", {}, CX_FORMATS.slice().reverse().map((f) => h("option", { value: f.k }, `${f.k} (${numText(f.s * 100, 1)} × ${numText(f.g * 100, 1)} cm)`))) : null;
  if (fmtSel) { fmtSel.value = cxState.fmt; fmtSel.addEventListener("change", () => { cxState.fmt = fmtSel.value; update(); }); }
  const out = h("div", { class: "calc-out" }), det = h("div"), sv = cxSaveButton();

  function update() {
    clear(out); clear(det); sv.set(null);
    const roll = rolls.find((r) => r.id === Number(rollSel.value));
    if (!roll) { out.append(h("p", { class: "notice" }, "Crie primeiro um rolo (botão «Gerir rolos»).")); return; }
    const w = cxNumIn(fW.value), l = cxNumIn(fL.value), copies = Math.max(1, Math.round(cxNumIn(fC.value) || 1)), extra = cxNumIn(fE.value);
    if (!byFormat && (!(w > 0) || !(l > 0))) { out.append(h("p", { class: "muted" }, "Indique a largura e o comprimento do trabalho para ver o preço.")); return; }
    const r = cxPrint(S, cxState.profile, mode, roll, rolls, w, l, copies, extra, cxState.fmt);
    if (r.error) {
      const F = CX_FORMATS.find((x) => x.k === cxState.fmt);
      out.append(h("p", { class: "notice" }, byFormat ? `O formato ${cxState.fmt} não cabe na largura do rolo (${cxM(roll.width_m)}). Escolha outro rolo ou outro formato.`
        : `O trabalho (${cxM(w)} × ${cxM(l)}) não cabe na largura do rolo (${cxM(roll.width_m)}). Escolha outro rolo ou reduza a largura.`)); return;
    }
    out.append(h("div", { class: "calc-final" }, h("span", {}, "PREÇO FINAL (sem IVA)"), h("b", {}, cxEur(r.final))));
    const typeName = { photo: "Fotografia/Cartaz", cad_color: "Plantas a Cores", cad_bw: "Plantas a Preto" }[cxState.profile];
    sv.set({ name: `Impressão de Grandes Formatos - ${typeName} - ${byFormat ? r.fm.k : `${numText(w, 2)} x ${numText(l, 2)} m`}`, category: "impressao", cents: Math.round(r.perCopy * 100) });
    if (mode === "format") {
      out.append(cxLine("Formato", r.fm.k), cxLine("Preço da tabela (por cópia)", cxEur(r.unit)),
        cxLine("Ajuste pelo rolo escolhido", r.noRef ? "sem rolo de referência" : r.refFail ? "sem ajuste (não cabe no rolo de referência)" : Math.abs(r.adjust) < 0.005 ? "sem ajuste" : `${r.adjust >= 0 ? "+" : "−"}${cxEur(Math.abs(r.adjust))}`),
        extra ? cxLine("Acabamentos extra", cxEur(extra)) : null);
    } else {
      out.append(cxLine("Preço calculado pela margem", cxEur(r.calc)), cxLine("Após arredondamento", cxEur(r.rounded)), cxLine("Preço mínimo aplicado?", r.minApplied ? "Sim" : "Não"));
    }
    out.append(cxLine("Preço por cópia", cxEur(r.perCopy)), cxLine("Preço por m² impresso", cxEur(r.perM2)), cxLine("Custo total", cxEur(r.cost)),
      cxLine("Lucro bruto", cxEur(r.profit)), cxLine("Margem real", `${numText(r.realMargin * 100, 1)}%`));
    det.append(h("details", { class: "calc-details" }, h("summary", {}, "Ver detalhe do cálculo"),
      cxLine("Cópias lado a lado (por fila)", String(r.fit.per)), cxLine("Filas de rolo necessárias", String(r.fit.rows)),
      r.fit.rotated ? cxLine("Trabalho rodado para poupar rolo", "sim") : null,
      cxLine("Comprimento de rolo gasto", cxM(r.fit.len)), cxLine("Área de papel gasta (largura total do rolo)", cxM2(r.fit.len * Number(roll.width_m))), cxLine("Área impressa", cxM2(r.printed)),
      cxLine("Papel", cxEur(r.parts.paper)), cxLine("Tinta", cxEur(r.parts.ink)), cxLine("Máquina / manutenção", cxEur(r.parts.machine)),
      cxLine("Mão de obra", cxEur(r.parts.labour)), cxLine("Custos fixos + acabamentos", cxEur(r.parts.fixed)), cxLine("CUSTO TOTAL", cxEur(r.cost), true)));
  }

  const hint = mode === "format" ? "Soma-se ao preço tal como o escreve (dobras, corte, etc.)" : "Entra no custo (leva margem): corte, laminação, ilhós, instalação…";
  body.append(h("div", { class: "calc-grid" },
    h("div", { class: "card" }, h("h2", { class: "serif" }, "Trabalho"),
      cxField("Tipo de impressão", profSel), modeSel ? cxField("Cálculo", modeSel) : null, cxField("Rolo", rollSel),
      byFormat ? cxField("Formato", fmtSel) : [cxField("Largura do trabalho (m)", fW), cxField("Comprimento do trabalho (m)", fL)],
      cxField("Cópias", fC), cxField("Acabamentos extra (€)", fE, hint)),
    h("div", { class: "card" }, h("h2", { class: "serif" }, "Preço"), out, sv.el)), det);
  update();
}

function cxVinylTab(body, S, vinyls, tapes) {
  const out = h("div", { class: "calc-out" }), det = h("div"), sv = cxSaveButton(), linesHost = h("div", { class: "vl-lines" });
  if (!cxState.vlines.length) cxState.vlines.push({ vinylId: null, w: "", l: "", copies: "1" });
  for (const ln of cxState.vlines) if (!vinyls.find((v) => v.id === ln.vinylId)) ln.vinylId = vinyls[0] ? vinyls[0].id : null;
  const tapeSel = h("select", {}, h("option", { value: "" }, "— sem fita de transferência"), tapes.map((t) => h("option", { value: t.id }, `${t.name} (${numText(t.width_m, 3)} m)`)));
  tapeSel.value = tapes.find((t) => String(t.id) === String(cxState.tapeId)) ? String(cxState.tapeId) : "";
  tapeSel.addEventListener("change", () => { cxState.tapeId = tapeSel.value; update(); });
  const fExtra = h("input", { type: "text", inputMode: "decimal", placeholder: "0,00", value: cxState.vextra, autocomplete: "off", oninput: (e) => { cxState.vextra = e.target.value; update(); } });

  function drawLines() {
    clear(linesHost);
    cxState.vlines.forEach((ln, i) => {
      const sel = h("select", {}, vinyls.map((v) => h("option", { value: v.id }, `${v.name} (${numText(v.width_m, 3)} m)`)));
      if (ln.vinylId != null) sel.value = String(ln.vinylId);
      sel.addEventListener("change", () => { ln.vinylId = Number(sel.value); update(); });
      const mk = (key, ph) => h("input", { type: "text", inputMode: "decimal", placeholder: ph, value: ln[key], autocomplete: "off", "aria-label": ph, oninput: (e) => { ln[key] = e.target.value; update(); } });
      linesHost.append(h("div", { class: "vl-row" }, sel, mk("w", "Largura (m)"), mk("l", "Comprimento (m)"), mk("copies", "Cópias"),
        cxState.vlines.length > 1 ? h("button", { type: "button", class: "icon", title: "Remover vinil", "aria-label": "Remover vinil", onclick: () => { cxState.vlines.splice(i, 1); drawLines(); update(); } }, "×") : h("span")));
    });
  }

  function update() {
    clear(out); clear(det); sv.set(null);
    if (!vinyls.length) { out.append(h("p", { class: "notice" }, "Crie primeiro um vinil (botão «Gerir vinis»).")); return; }
    const lines = [];
    for (const ln of cxState.vlines) {
      const w = cxNumIn(ln.w), l = cxNumIn(ln.l);
      if (!(w > 0) || !(l > 0)) continue;
      lines.push({ vinyl: vinyls.find((v) => v.id === Number(ln.vinylId)), w, l, copies: Math.max(1, Math.round(cxNumIn(ln.copies) || 1)) });
    }
    if (!lines.length) { out.append(h("p", { class: "muted" }, "Indique a largura e o comprimento do trabalho para ver o preço.")); return; }
    const tape = tapes.find((t) => String(t.id) === String(tapeSel.value)) || null;
    const r = cxVinyl(S, lines, tape, cxNumIn(fExtra.value));
    if (r.errors.length) { out.append(...r.errors.map((e) => h("p", { class: "notice" }, e + " Escolha outro vinil ou reduza o trabalho."))); return; }
    const dims = (x) => `${numText(x.w, 2)} x ${numText(x.l, 2)} m`;
    if (lines.length === 1) {
      const one = cxVinyl(S, [{ ...lines[0], copies: 1 }], tape, cxNumIn(fExtra.value));
      sv.set({ name: `Vinil de Recorte - ${dims(lines[0])}`, category: "vinil de recorte", cents: Math.round(one.final * 100) });
    } else sv.set({ name: `Vinil de Recorte - ${lines.map((x) => dims(x) + (x.copies > 1 ? ` (×${x.copies})` : "")).join(" + ")}`, category: "vinil de recorte", cents: Math.round(r.final * 100) });
    out.append(h("div", { class: "calc-final" }, h("span", {}, "PREÇO FINAL (sem IVA)"), h("b", {}, cxEur(r.final))),
      cxLine("Preço calculado pela margem", cxEur(r.calc)), cxLine("Preço por m² do trabalho", cxEur(r.perM2)), cxLine("Área do trabalho (retângulos)", cxM2(r.area)),
      cxLine("Custo total", cxEur(r.cost)), cxLine("Lucro bruto", cxEur(r.profit)), cxLine("Margem real", `${numText(r.realMargin * 100, 1)}%`),
      r.tapeNarrow ? h("p", { class: "notice" }, "A fita escolhida é mais estreita do que alguma peça: confirme a fita.") : null);
    det.append(h("details", { class: "calc-details" }, h("summary", {}, "Ver detalhe do cálculo"),
      r.lines.map((x) => [
        cxLine(`${x.ln.vinyl.name}: cópias lado a lado / filas`, `${x.f.per} / ${x.f.rows}${x.f.rotated ? " (rodado)" : ""}`),
        cxLine(`${x.ln.vinyl.name}: comprimento de vinil gasto`, cxM(x.f.len)), cxLine(`${x.ln.vinyl.name}: custo do vinil`, cxEur(x.cost))]),
      cxLine("Vinil", cxEur(r.vinylCost)), cxLine("Fita de transferência", cxEur(r.tapeCost)), cxLine("Corte (máquina / desgaste)", cxEur(r.cut)),
      cxLine("Mão de obra", cxEur(r.labour)), cxLine("Custos fixos + extras", cxEur(r.fixed)), cxLine("CUSTO TOTAL", cxEur(r.cost), true)));
  }

  body.append(h("div", { class: "calc-grid" },
    h("div", { class: "card" }, h("h2", { class: "serif" }, "Trabalho"),
      h("div", { class: "vl-head muted small" }, h("span", {}, "Vinil"), h("span", {}, "Largura (m)"), h("span", {}, "Comprimento (m)"), h("span", {}, "Cópias"), h("span")),
      linesHost,
      btn("+ Adicionar vinil", () => { cxState.vlines.push({ vinylId: vinyls[0] ? vinyls[0].id : null, w: "", l: "", copies: "1" }); drawLines(); update(); }),
      cxField("Fita de transferência", tapeSel), cxField("Acabamentos extra (€)", fExtra, "Entra no custo (leva margem): variantes fora do normal")),
    h("div", { class: "card" }, h("h2", { class: "serif" }, "Preço"), out, sv.el)), det);
  drawLines(); update();
}

function cxCardsTab(body, S) {
  const out = h("div", { class: "calc-out" }), sv = cxSaveButton();
  const sides = h("select", {}, [["f", "Só frente"], ["fb", "Frente e verso"]].map(([k, t]) => h("option", { value: k }, t))); sides.value = cxState.csides;
  sides.addEventListener("change", () => { cxState.csides = sides.value; update(); });
  const qty = h("input", { type: "text", inputMode: "numeric", value: cxState.cqty, autocomplete: "off", oninput: (e) => { cxState.cqty = e.target.value; update(); } });
  const corners = h("input", { type: "checkbox", checked: !!cxState.ccorners }); corners.addEventListener("change", () => { cxState.ccorners = corners.checked; update(); });
  function update() {
    clear(out); sv.set(null);
    const q = Math.round(cxNumIn(qty.value));
    if (!(q >= 1)) { out.append(h("p", { class: "muted" }, "Indique a quantidade de cartões.")); return; }
    const r = cxCards(S, sides.value, q, corners.checked);
    out.append(h("div", { class: "calc-final" }, h("span", {}, "PREÇO FINAL (sem IVA)"), h("b", {}, cxEur(r.total))),
      cxLine("Preço por cartão", `${numText(r.perCard, 3)} €`));
    sv.set({ name: `Cartões de Visita - ${sides.value === "fb" ? "Frente e Verso" : "Frente"} - Pack ${q}${corners.checked ? " - Cantos redondos" : ""}`, category: "impressao", cents: Math.round(r.total * 100) });
  }
  body.append(h("div", { class: "calc-grid" },
    h("div", { class: "card" }, h("h2", { class: "serif" }, "Cartões de visita"),
      cxField("Impressão", sides), cxField("Quantidade", qty), h("label", { class: "check" }, corners, "Cantos redondos")),
    h("div", { class: "card" }, h("h2", { class: "serif" }, "Preço"), out, sv.el)));
  update();
}

function cxSheetsTab(body, S) {
  const out = h("div", { class: "calc-out" }), sv = cxSaveButton();
  const fmt = h("select", {}, Object.keys(S.sheets).map((k) => h("option", { value: k }, k))); fmt.value = cxState.shfmt;
  const gram = h("select", {});
  const fillGrams = () => {
    const gs = Object.keys(S.sheets[fmt.value]);
    clear(gram).append(gs.map((g) => h("option", { value: g }, `${g} g`)));
    gram.value = gs.includes(cxState.shgram) ? cxState.shgram : gs[0]; cxState.shgram = gram.value;
  };
  fmt.addEventListener("change", () => { cxState.shfmt = fmt.value; fillGrams(); update(); });
  gram.addEventListener("change", () => { cxState.shgram = gram.value; update(); });
  const sides = h("select", {}, [["f", "Só frente"], ["fb", "Frente e verso"]].map(([k, t]) => h("option", { value: k }, t))); sides.value = cxState.shsides;
  sides.addEventListener("change", () => { cxState.shsides = sides.value; update(); });
  const qty = h("input", { type: "text", inputMode: "numeric", value: cxState.shqty, autocomplete: "off", oninput: (e) => { cxState.shqty = e.target.value; update(); } });
  function update() {
    clear(out); sv.set(null);
    const q = Math.round(cxNumIn(qty.value));
    if (!(q >= 1)) { out.append(h("p", { class: "muted" }, "Indique a quantidade de folhas.")); return; }
    const front = S.sheets[fmt.value][gram.value], both = sides.value === "fb";
    const per = Math.round(front * (both ? 2 : 1) * 100) / 100, total = Math.round(per * q * 100) / 100;
    out.append(h("div", { class: "calc-final" }, h("span", {}, "PREÇO FINAL (sem IVA)"), h("b", {}, cxEur(total))),
      cxLine("Preço por folha", cxEur(per)), cxLine("Quantidade", `${q} folha${q === 1 ? "" : "s"}`));
    sv.set({ name: `Impressão Cor - ${both ? "Frente e Verso" : "Frente"} - ${fmt.value} - ${gram.value}g`, category: "impressao", cents: Math.round(per * 100) });
  }
  body.append(h("div", { class: "calc-grid" },
    h("div", { class: "card" }, h("h2", { class: "serif" }, "Folhas A3 a A6"), cxField("Formato", fmt), cxField("Gramagem", gram), cxField("Impressão", sides),
      cxField("Quantidade de folhas", qty, "Frente e verso = 2× o preço da frente.")),
    h("div", { class: "card" }, h("h2", { class: "serif" }, "Preço"), out, sv.el, h("p", { class: "muted small" }, "«Guardar no catálogo» guarda o preço de 1 folha; a quantidade põe-se no orçamento."))));
  fillGrams(); update();
}

function cxFlyersTab(body, S) {
  const out = h("div", { class: "calc-out" }), sv = cxSaveButton();
  const size = h("select", {}, [["a6", "A6"], ["a5", "A5"]].map(([k, t]) => h("option", { value: k }, t))); size.value = cxState.fsize;
  size.addEventListener("change", () => { cxState.fsize = size.value; refresh(); });
  const sides = h("select", {}, [["f", "Só frente"], ["fb", "Frente e verso"]].map(([k, t]) => h("option", { value: k }, t))); sides.value = cxState.fsides;
  sides.addEventListener("change", () => { cxState.fsides = sides.value; update(); });
  const qty = h("input", { type: "text", inputMode: "numeric", value: cxState.fqty, autocomplete: "off", oninput: (e) => { cxState.fqty = e.target.value; update(); } });
  function update() {
    clear(out); sv.set(null);
    const q = Math.round(cxNumIn(qty.value));
    if (!(q >= 1)) { out.append(h("p", { class: "muted" }, "Indique a quantidade de flyers.")); return; }
    const r = cxCards(S, sides.value, q, false, size.value === "a5" ? "flyer_a5" : "flyer_a6");
    out.append(h("div", { class: "calc-final" }, h("span", {}, "PREÇO FINAL (sem IVA)"), h("b", {}, cxEur(r.total))),
      cxLine("Preço por flyer", `${numText(r.perCard, 3)} €`));
    sv.set({ name: `Flyers ${size.value === "a5" ? "A5" : "A6"} - ${sides.value === "fb" ? "Frente e Verso" : "Frente"} - Pack ${q}`, category: "impressao", cents: Math.round(r.total * 100) });
  }
  body.append(h("div", { class: "calc-grid" },
    h("div", { class: "card" }, h("h2", { class: "serif" }, "Flyers"), cxField("Formato", size), cxField("Impressão", sides), cxField("Quantidade", qty)),
    h("div", { class: "card" }, h("h2", { class: "serif" }, "Preço"), out, sv.el)));
  update();
}
