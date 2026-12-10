"use strict";
/* =============================================================================
   whiteprints · ecrãs: Hoje, Clientes (+ ficha), Trabalhos, Relatório, Catálogo
   ============================================================================= */

const F = {   // filtros que se mantêm enquanto a janela está aberta
  jobs: { status: "open", owner: "", cat: "", q: "" }, clients: { q: "" },
  tasks: { who: "me", done: false, q: "" }, clientTab: "Trabalhos", pendingJobStatus: null,
};

const payLabel = (j) => {
  const pi = payInfo(j);
  if (pi) return h("span", { class: pi.overdue ? "danger" : "warn" }, (pi.overdue ? "Em atraso" : "Por cobrar") + payText(pi));
  return j.paid ? "Pago" : Number(j.paid_amount_cents) > 0 ? `Parcial · ${eur(j.paid_amount_cents)}` : "Por pagar";
};
function searchBox(placeholder, value, onInput) {
  return h("input", { type: "search", class: "search", placeholder, value, oninput: debounce((e) => onInput(e.target.value), 120) });
}
function selectBox(options, value, onChange) {
  const s = h("select", { onchange: (e) => onChange(e.target.value) }, options.map(([l, v]) => h("option", { value: v }, l)));
  s.value = value;
  return s;
}

/* ---------- Hoje ---------- */
async function pageToday(root) {
  const a = await API.home(S.me && S.me.id);
  const today = todayISO();
  const wd = (iso) => { const t = new Date(iso + "T12:00:00").toLocaleDateString("pt-PT", { weekday: "long" }).slice(0, 3); return `${t.charAt(0).toUpperCase()}${t.slice(1)} ${Number(iso.slice(8))}`; };
  const niceDay = (iso) => { const d = new Date(iso + "T12:00:00"), w = d.toLocaleDateString("pt-PT", { weekday: "long" }).replace("-feira", ""); return `${w.charAt(0).toUpperCase()}${w.slice(1)}, ${d.getDate()} de ${d.toLocaleDateString("pt-PT", { month: "long" })}`; };
  /* Lista única «Hoje e a seguir»: o que já devia estar feito vem primeiro; depois o que está marcado, por dia e hora. */
  const items = [];
  const seen = new Set();
  const add = (key, o) => { if (seen.has(key)) return; seen.add(key); items.push(o); };
  const jobItem = (j, tag) => ({ date: j.due_date || today, time: "", title: `${orderNo(j.reference)} · ${j.client_name}`, sub: j.notes ? String(j.notes).split("\n")[0].slice(0, 70) : "", tag, onClick: () => openJob({ jobId: j.id }) });
  (a.overdue_jobs || []).forEach((j) => add("j" + j.id, { ...jobItem(j, "Atrasado"), late: true }));
  (a.events || []).forEach((ev) => add("e" + ev.id, { date: ev.start_on < today ? today : ev.start_on, time: ev.start_time ? fmtTime(ev.start_time) : "", title: ev.title, pre: ev.start_time ? fmtTime(ev.start_time) : "", sub: eventSubtitle(ev), tag: label(ev.kind),
    onClick: async () => { if (await editEvent(ev)) refresh(); } }));
  (a.due_jobs || []).forEach((j) => add("j" + j.id, jobItem(j, "Prazo")));
  (a.in_proof || []).forEach((j) => add("j" + j.id, jobItem(j, "Prova")));
  items.sort((x, y) => (y.late === true) - (x.late === true) || x.date.localeCompare(y.date) || (x.time || "99").localeCompare(y.time || "99"));
  const when = (it) => it.late ? `há ${Math.max(1, daysBetween(it.date, today))} d` : it.date === today ? (it.time || "hoje") : wd(it.date);
  const itemRow = (it) => h("div", { class: "row-card", tabindex: 0, onclick: it.onClick, onkeydown: (e) => { if (e.key === "Enter" && e.target === e.currentTarget) it.onClick(); } },
    h("span", { class: "when" + (it.late ? " late" : "") }, when(it)),
    h("div", { class: "grow" }, h("b", {}, it.date !== today && it.pre ? `${it.pre} · ${it.title}` : it.title), it.sub ? h("div", { class: "muted" }, it.sub) : null),
    h("span", { class: "tag" + (it.late ? " danger" : "") }, it.tag));
  let all = false;
  const listBox = h("section", { class: "box" }), listHost = h("div"), more = h("button", { type: "button", class: "linklike", style: { marginTop: "10px" }, onclick: () => { all = !all; draw(); } });
  const draw = () => {
    clear(listHost);
    const shown = all ? items : items.slice(0, 10);
    shown.forEach((it) => listHost.append(itemRow(it)));
    if (!items.length) listHost.append(h("p", { class: "empty-note" }, "Nada marcado para hoje nem para os próximos dias."));
    more.hidden = items.length <= 10; more.textContent = all ? "Ver menos" : `Ver todos (${items.length})`;
  };
  listBox.append(h("h3", {}, h("span", {}, "Hoje e a seguir"), h("span", {}, items.length ? String(items.length) : "")), listHost, more);
  draw();

  /* Por fazer: tarefas atrasadas, com prazo próximo e as minhas. */
  const tasks = [], tseen = new Set();
  [...(a.overdue_tasks || []), ...(a.due_tasks || []), ...(a.mine || [])].forEach((t) => { if (!tseen.has(t.id)) { tseen.add(t.id); tasks.push(t); } });
  const taskRow = (t) => rowCard(t.title, [t.client_name, t.job_ref ? orderNo(t.job_ref) : null].filter(Boolean).join(" · "), t.due_date,
    async () => { if (await editTask(t)) refresh(); }, { taskId: t.id });
  /* Pedidos recebidos que ainda não têm preços: é aqui que se vai criar e enviar o orçamento. */
  const toQuote = a.to_quote || [];
  const quoteBox = toQuote.length ? h("section", { class: "box" }, h("h3", {}, h("span", {}, "Por orçamentar"), h("span", {}, String(toQuote.length))),
    toQuote.slice(0, 6).map((j) => h("div", { class: "row-card", tabindex: 0, onclick: () => openJob({ jobId: j.id }), onkeydown: (e) => { if (e.key === "Enter" && e.target === e.currentTarget) openJob({ jobId: j.id }); } },
      h("div", { class: "grow" }, h("b", {}, `${orderNo(j.reference)} · ${j.client_name}`), j.notes ? h("div", { class: "muted" }, String(j.notes).replace(/^Pedido do cliente:\s*/, "").split("\n")[0].slice(0, 70)) : null),
      h("span", { class: "tag" }, "Pedido")))) : null;
  const todoBox = h("section", { class: "box" }, h("h3", {}, h("span", {}, "Por fazer"), h("span", {}, tasks.length ? String(tasks.length) : "")),
    tasks.length ? tasks.slice(0, 6).map(taskRow) : h("p", { class: "empty-note" }, "Nada por fazer."));

  /* Por cobrar agrupado por cliente; ao clicar abre um pop-up com os trabalhos desse cliente. */
  const unpaid = a.unpaid_jobs || [];
  const unpaidTotal = unpaid.reduce((t, j) => t + (payInfo(j) ? payInfo(j).missing || 0 : 0), 0);
  const byClient = new Map();
  for (const j of unpaid) {
    const pi = payInfo(j); if (!pi) continue;
    const k = j.client_id != null ? "c" + j.client_id : "n" + (j.client_name || "");
    if (!byClient.has(k)) byClient.set(k, { name: j.client_name || "Sem cliente", jobs: [] });
    byClient.get(k).jobs.push({ j, pi });
  }
  const groups = [...byClient.values()].map((g) => ({ ...g, total: g.jobs.reduce((t, x) => t + (x.pi.missing || 0), 0), late: g.jobs.some((x) => x.pi.overdue) }))
    .sort((x, y) => (y.late - x.late) || (y.total - x.total));
  const openUnpaid = (g) => openModal({ title: `${g.name} · por cobrar`, body: (close) => {
    const rows = g.jobs.map(({ j, pi }) => h("div", { class: "row-card", tabindex: 0, onclick: (e) => { if (!e.target.closest("button")) { close(); openJob({ jobId: j.id }); } } },
      h("div", { class: "grow" }, h("b", {}, orderNo(j.reference)), h("div", { class: "muted" }, pi.since >= 1 ? `completo há ${pi.since} dia(s)` : "completo hoje")),
      h("span", { class: pi.overdue ? "danger b" : "warn b" }, pi.overdue ? "Em atraso" : "Por cobrar"),
      h("b", {}, pi.missing == null ? "" : eur(pi.missing)),
      btn("Marcar como pago", async () => { if ((await run(() => API.markJobPaid(j.id))).ok) { toast("Marcado como pago."); close(); refresh(); } })));
    return h("div", { class: "modal-body" }, h("p", { class: "muted" }, `${g.jobs.length} trabalho(s) completo(s) por cobrar · total `, h("b", {}, eur(g.total))), h("div", { class: "rows" }, rows),
      h("div", { class: "modal-foot" }, btn("Fechar", () => close()), h("div", { class: "spacer" }),
        g.jobs.length > 1 ? btn("Marcar todos como pagos", async () => {
          for (const x of g.jobs) { if (!(await run(() => API.markJobPaid(x.j.id))).ok) break; }
          toast("Marcado como pago."); close(); refresh();
        }, "primary") : null));
  } });
  const unpaidRows = groups.map((g) => h("div", { class: "row-card", tabindex: 0, "data-client": g.name, onclick: () => openUnpaid(g) },
    h("div", { class: "grow" }, h("b", {}, g.name), h("div", { class: "muted" }, `${g.jobs.length} trabalho${g.jobs.length === 1 ? "" : "s"}`)),
    h("span", { class: "tag" + (g.late ? " danger" : "") }, g.late ? "Em atraso" : "Por cobrar"), h("span", { class: "when" }, eur(g.total))));
  const unpaidBox = unpaid.length ? h("section", { class: "box" }, h("h3", {}, h("span", {}, "Por cobrar"), h("span", {}, unpaidTotal ? eur(unpaidTotal) : "")), unpaidRows) : null;

  const billed = Number(a.month_billed_cents || 0);
  root.append(h("div", { class: "page-head" },
    h("div", {}, h("div", { class: "sec-label" }, h("b", {}, "01"), "Hoje"), h("h1", {}, niceDay(today))),
    h("div", { class: "spacer" }), h("div", { class: "fat" }, h("span", { class: "lab" }, "Faturado no mês"), h("b", {}, eur(billed)))),
    h("div", { class: "hoje-grid" }, listBox, h("div", { class: "hoje-col" }, quoteBox, todoBox, unpaidBox)));
}
function rowCard(title, subtitle, due, onClick, { status, taskId } = {}) {
  const late = due && daysBetween(todayISO(), due) < 0;
  return h("div", { class: "row-card", tabindex: 0, onclick: (e) => { if (!e.target.closest("input,label")) onClick(); }, onkeydown: (e) => { if (e.key === "Enter" && e.target === e.currentTarget) onClick(); } },
    taskId != null ? h("input", { type: "checkbox", title: "Marcar como feita", "aria-label": "Marcar como feita", onchange: async (e) => {
      if (e.target.checked && (await run(() => API.completeTask(taskId))).ok) refresh(); else e.target.checked = false; } }) : null,
    h("div", { class: "grow" }, h("b", {}, title), subtitle ? h("div", { class: "muted" }, subtitle) : null),
    status ? pill(status) : null,
    due ? h("span", { class: late ? "danger b" : "muted" }, `${fmtDate(due)} · ${dueLabel(due)}`) : null);
}

/* ---------- Clientes ---------- */
async function pageClients(root) {
  const clients = await API.clients();
  const tableHost = h("div");
  const draw = () => {
    const rows = clients.filter((c) => matches(F.clients.q, c.name, c.email, c.phone, c.tax_id)).map((c) => ({
      onClick: () => { location.hash = `#/clientes/${c.id}`; },
      cells: [{ t: c.name, b: true }, [c.phone, c.email].filter(Boolean).join(" · ") || "—",
        { t: Number(c.open_jobs) ? `${c.open_jobs} em curso` : (Number(c.total_jobs) ? `${c.total_jobs} no total` : "—"), r: true }],
    }));
    clear(tableHost).append(table(["Cliente", "Contacto", { t: "Trabalhos", r: true }], rows,
      { empty: clients.length ? "Nenhum cliente corresponde à pesquisa." : "Ainda não há clientes. Comece por «+ Novo cliente»." }));
  };
  root.append(pageHeader("Clientes", btn("+ Novo cliente", async () => { const id = await editClient(null); if (id) location.hash = `#/clientes/${id}`; }, "primary")),
    h("div", { class: "filters" }, searchBox("Procurar cliente…", F.clients.q, (v) => { F.clients.q = v; draw(); })), tableHost);
  draw();
}

async function pageClient(root, id) {
  const ov = await API.clientOverview(id);
  const c = ov.client;
  const [files] = [null];
  void files;
  const openJobs = ov.jobs.filter((j) => !["Entregue", "Cancelado"].includes(j.status)).length;
  const bits = [c.phone, c.email, c.tax_id ? `NIF ${c.tax_id}` : null, c.address, `Chegou por: ${label(c.source)}`, c.vendus_ref ? `Vendus: ${c.vendus_ref}` : null, c.auto_emails === false ? "Sem emails automáticos" : null].filter(Boolean);
  const tabs = {
    Trabalhos: () => table(["Nº", "Categorias", "Estado", "Prazo", "Pagamento", { t: "Valor", r: true }], ov.jobs.map((j) => ({
      onClick: () => openJob({ jobId: j.id }),
      cells: [{ t: orderNo(j.reference), b: true }, catTags(j), statusCell(j), dueCell(j.due_date, j.delivered_on, j.status === "Entregue"), payLabel(j), moneyCell(j.net_cents)],
    })), { empty: "Este cliente ainda não tem trabalhos." }),
    Ficheiros: () => filesPanel({ client: c }).el,
    Contactos: () => h("div", {}, h("div", { class: "toolbar" }, btn("+ Novo contacto", async () => { if (await editContact(c.id)) refresh(); }, "primary")),
      table(["Nome", "Cargo", "Email", "Telefone", "Principal", ""], ov.contacts.map((k) => ({
        onClick: async () => { if (await editContact(c.id, k)) refresh(); },
        cells: [{ t: k.name, b: true }, k.role || "—", k.email || "—", k.phone || "—", k.is_primary ? "✓" : "",
          { node: btn("Remover", async () => { if (await confirmDialog("Remover contacto", `Remover ${k.name}?`, { yes: "Remover", danger: true }) && (await run(() => API.remove("contacts", k.id))).ok) refresh(); }, "danger") }],
      })), { empty: "Sem contactos. Junte as pessoas com quem fala neste cliente." })),
  };
  const body = h("div", { class: "tab-body card" });
  const bar = h("div", { class: "tabs" });
  const show = () => {
    if (!tabs[F.clientTab]) F.clientTab = "Trabalhos";
    clear(bar); clear(body);
    Object.keys(tabs).forEach((k) => bar.append(h("button", { type: "button", class: "tab" + (F.clientTab === k ? " on" : ""), onclick: () => { F.clientTab = k; show(); } }, k)));
    body.append(tabs[F.clientTab]());
  };
  show();
  root.append(
    h("div", { class: "page-head" }, btn("← Clientes", () => { location.hash = "#/clientes"; }, "flat"), h("div", { class: "spacer" }),
      btn("Editar", async () => { if (await editClient(c)) refresh(); }),
      btn("+ Trabalho", () => openJob({ clientId: c.id }), "primary"),
      moreMenu([["Apagar cliente…", async () => {
        if (!(await confirmDialog("Apagar cliente", `Apagar «${c.name}» e TUDO o que tem: ${ov.jobs.length} trabalho(s), contactos, tarefas e ficheiros. Não dá para desfazer (faça antes uma cópia de segurança, se tiver dúvidas).`, { yes: "Apagar", danger: true }))) return;
        const r = await run(async () => {
          const fl = await API.files(c.id, null);
          await API.deleteClient(c.id);
          const paths = [...new Set(fl.map((f) => f.storage_path))];
          if (paths.length) await sb.storage.from(BUCKET).remove(paths);
        });
        if (r.ok) location.hash = "#/clientes";
      }, true]])),
    h("div", { class: "client-head" }, h("h1", { class: "serif" }, c.name), pill(c.status)),
    h("p", { class: "muted" }, bits.join("  ·  ")), c.notes ? h("p", { class: "notes" }, c.notes) : null,
    h("div", { class: "chips" },
      h("span", { class: "chip" }, h("b", {}, String(openJobs)), " em curso"),
      h("span", { class: "chip" }, h("b", {}, eur(ov.billed_net_cents)), " entregue")),
    bar, body);
}

/* ---------- Trabalhos ---------- */
/* Etiquetas de categoria de um trabalho (vêm das linhas). */
function catTags(j) {
  const cats = (j.cats || []);
  return cats.length ? h("span", { class: "tags" }, cats.map((c) => h("span", { class: `tag t-${c.replace(/\s/g, "-")}` }, label(c)))) : { t: "—", c: "muted" };
}
/* Estado + pequena nota nos «Pedido recebido» (preenchido / à espera). */
function statusCell(j) {
  if (j.status !== "Pedido recebido" || j.on_hold) return { node: jobPill(j) };
  return { node: h("span", {}, jobPill(j), " ", h("span", { class: j.request_at ? "ok b" : "muted", style: { fontSize: "12px" } }, j.request_at ? "preenchido" : j.public_token ? "à espera do cliente" : "")) };
}
async function pageJobs(root) {
  if (F.pendingJobStatus) { F.jobs.status = F.pendingJobStatus; F.pendingJobStatus = null; }
  const jobs = await API.jobs();
  const invJobs = new Set(((await API.files(null, null).catch(() => [])) || []).filter((f) => f.kind === "fatura").map((f) => f.job_id));
  const host = h("div"), total = h("p", { class: "total" }), pillsHost = h("div", { class: "pills" });
  const FILTERS = [["Em curso", "open"], ["Todos", "all"], ["Por entregar", "Completo"], ["Por cobrar", "unpaid"]];
  const draw = () => {
    const f = F.jobs;
    const shown = jobs.filter((j) => (f.status === "all" || (f.status === "open" && !["Entregue", "Cancelado"].includes(j.status)) || (f.status === "unpaid" && !!payInfo(j)) || j.status === f.status)
      && matches(f.q, j.client_name, j.reference, "#" + j.reference, j.notes));
    clear(host);
    const head = ["Nº", "Cliente", "Estado", "Prazo de entrega", { t: "Valor", r: true }];
    const rowOf = (j) => {
      const pi = payInfo(j), cats = (j.cats || []).map(label).join(" · ");
      return {
        onClick: () => openJob({ jobId: j.id }),
        cells: [{ t: orderNo(j.reference), c: "muted" }, { node: h("span", { class: "nm2" }, h("b", {}, j.client_name), cats ? h("i", {}, cats) : null) },
          { node: h("span", {}, statusCell(j).node, pi ? h("span", { class: "tag" + (pi.overdue ? " danger" : ""), style: { marginLeft: "10px" } }, pi.overdue ? "Em atraso" : "Por cobrar") : null, invJobs.has(j.id) ? h("span", { class: "tag inv", title: "Tem fatura anexada", style: { marginLeft: "8px" } }, "Fatura") : null) },
          dueCell(j.due_date, j.delivered_on, j.status === "Entregue" || j.status === "Cancelado"), moneyCell(j.net_cents)],
      };
    };
    const live = shown.filter((j) => !j.on_hold);
    if (live.length) host.append(table(head, live.map(rowOf)));
    const held = shown.filter((j) => j.on_hold);
    if (held.length) {                                                   // Stand-by: secção à parte, fechada por defeito
      host.append(h("section", {}, h("h3", { class: "section hold-toggle", tabindex: 0, role: "button", onclick: () => { F.jobs.showHold = !F.jobs.showHold; draw(); } },
        `${F.jobs.showHold ? "▾" : "▸"} Em stand-by  ·  ${held.length}`),
        F.jobs.showHold ? h("div", { class: "held" }, table(head, held.map(rowOf))) : null));
    }
    if (!shown.length) host.append(emptyNote(jobs.length ? "Nenhum trabalho com estes filtros." : "Ainda não há trabalhos. Crie um com «+ Novo trabalho»."));
    total.textContent = live.length ? `${live.length} trabalho(s) · ${eur(live.reduce((s, j) => s + j.net_cents, 0))}` : "";
    clear(pillsHost).append(FILTERS.map(([t, v]) => h("button", { type: "button", class: "pill-btn" + (f.status === v ? " on" : ""), onclick: () => { F.jobs.status = v; draw(); } }, t)),
      h("span", { class: "spacer" }), searchBox("Pesquisar…", f.q, (v) => { F.jobs.q = v; draw(); }));
  };
  root.append(pageHeader("Trabalhos", btn("+ Pedido ao cliente", async () => { if (await newRequestDialog()) refresh(); }), btn("+ Novo trabalho", () => openJob({}), "primary")),
    pillsHost, host, total);
  draw();
}

/* ---------- Relatório mensal ---------- */
const monthKey = (iso) => iso.slice(0, 7);
function shiftMonth(key, n) { const [y, m] = key.split("-").map(Number), d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; }
const monthName = (key) => { const [y, m] = key.split("-").map(Number); return `${MONTHS[m - 1].charAt(0).toUpperCase()}${MONTHS[m - 1].slice(1)} ${y}`; };
/* Mês corrente compara-se com o mesmo dia do mês anterior; meses fechados, com o mês anterior inteiro. */
const reportBase = (r) => (r.is_current && r.prev_same_day_cents != null ? Number(r.prev_same_day_cents) : Number(r.prev_billed_cents));
const pctChange = (now, before) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);

function reportChart(series, activeKey) {
  const W = 620, H = 220, top = 26, bottom = 28, left = 8, n = series.length, slot = (W - left * 2) / n, bw = Math.min(30, slot * 0.62);
  const max = Math.max(1, ...series.map((m) => Math.max(Number(m.billed_cents), Number(m.goal_cents)))) * 1.08, base = H - bottom;
  const y = (c) => base - (Number(c) / max) * (base - top);
  let g = "", step = "";
  series.forEach((m, i) => {
    const x = left + i * slot + slot / 2, k = monthKey(m.month), on = k === activeKey, yy = y(m.billed_cents);
    g += `<rect x="${(x - bw / 2).toFixed(1)}" y="${yy.toFixed(1)}" width="${bw}" height="${Math.max(0, base - yy).toFixed(1)}" rx="4" fill="${on ? "#d9cfba" : "#2b2a27"}"/>`;
    g += `<text x="${x.toFixed(1)}" y="${(yy - 5).toFixed(1)}" text-anchor="middle" font-size="10" fill="#b0ada5">${Math.round(Number(m.billed_cents) / 100)}</text>`;
    g += `<text x="${x.toFixed(1)}" y="${H - 9}" text-anchor="middle" font-size="11" fill="#8a877f">${MONTHS_SHORT[Number(k.slice(5)) - 1]}</text>`;
    const gy = y(m.goal_cents).toFixed(1);
    step += `${i ? "L" : "M"}${(left + i * slot).toFixed(1)},${gy} L${(left + (i + 1) * slot).toFixed(1)},${gy} `;
  });
  const el = h("div", { class: "rp-chart" });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Faturado nos últimos 12 meses">${g}<path d="${step}" fill="none" stroke="#d08a78" stroke-width="1.5" stroke-dasharray="5 4"/></svg>`;
  return el;
}

async function pageReport(root, arg) {
  const todayKey = monthKey(todayISO());
  const key = /^\d{4}-\d{2}$/.test(arg || "") ? arg : todayKey;
  const r = await API.monthReport(key + "-01");
  const billed = Number(r.billed_cents), goal = Number(r.goal_cents), prev = Number(r.prev_billed_cents);
  const prevKey = shiftMonth(key, -1), count = Number(r.jobs_count), avg = Number(r.avg_cents);
  const goPct = goal > 0 ? Math.round((billed / goal) * 100) : 0;
  const editGoal = async () => {
    const vals = await formDialog({
      title: `Objetivo de ${monthName(key).toLowerCase()}`, values: { goal: goal / 100 }, ok: "Guardar", required: ["goal"],
      intro: key === todayKey ? "Valor a faturar neste mês (com IVA). Os meses seguintes herdam este valor; os anteriores mantêm o que tinham." : "Só altera este mês.",
      fields: [{ key: "goal", label: "Objetivo (€)", type: "number", dec: 2 }],
      validate: (v) => (typeof v.goal === "number" && v.goal >= 0 ? null : "Indique um valor válido."),
    });
    if (vals && (await run(() => API.setGoal(Math.round(vals.goal * 100), key + "-01"))).ok) { toast("Objetivo guardado."); refresh(); }
  };
  const base = reportBase(r), ch = pctChange(billed, base), upto = r.is_current ? ` até ao dia ${Number(todayISO().slice(8, 10))}` : "";
  const pm = monthName(prevKey).split(" ")[0].toLowerCase();
  const stat = (lab, num, ...sub) => h("div", { class: "card stat" }, h("span", { class: "lab2" }, lab), h("span", { class: "n" }, num), h("div", { class: "muted small" }, sub));
  const catMax = Math.max(1, ...r.by_category.map((c) => Number(c.gross_cents)));
  const jobsList = r.jobs;
  const pdf = () => printReport(r, key);
  root.append(
    h("div", { class: "page-head" }, h("div", {}, h("div", { class: "sec-label" }, h("b", {}, "08"), "Relatório"), h("h1", {}, "Relatório mensal")), h("div", { class: "spacer" }),
      h("div", { class: "month-nav" },
        h("button", { type: "button", class: "btn", "aria-label": "Mês anterior", onclick: () => { location.hash = `#/relatorio/${prevKey}`; } }, "‹"),
        h("span", { class: "mn-label" }, monthName(key)),
        h("button", { type: "button", class: "btn", "aria-label": "Mês seguinte", disabled: key >= todayKey, onclick: () => { location.hash = `#/relatorio/${shiftMonth(key, 1)}`; } }, "›")),
      btn("Guardar em PDF", pdf, "primary")),
    h("div", { class: "rp-stats" },
      stat("Faturado", eur(billed),
        ch == null ? `${pm}${upto}: ${eur(base)}` : [h("b", { class: ch >= 0 ? "ok" : "danger" }, `${ch >= 0 ? "▲" : "▼"} ${Math.abs(ch)} %`), ` vs ${pm}${upto} (${eur(base)})`]),
      stat("Falta", eur(Math.max(goal - billed, 0)), goal <= 0 ? "Sem objetivo definido" : billed >= goal ? "Objetivo atingido" : `para chegar aos ${eur(goal)}`),
      stat("Objetivo", eur(goal), `${goPct} % atingido · `, h("button", { type: "button", class: "linklike", onclick: editGoal }, "editar")),
      stat("Trabalhos", String(count), `${pm}: ${r.prev_jobs_count}`),
      stat("Valor médio", eur(avg), `${pm}: ${eur(r.prev_avg_cents)}`)),
    h("div", { class: "rp-grid" },
      h("div", { class: "card" }, h("h3", { class: "serif" }, `Últimos 12 meses · linha = objetivo`), reportChart(r.series, key)),
      h("div", { class: "card" },
        h("h3", { class: "serif" }, "Por categoria"),
        r.by_category.length ? h("div", { class: "rp-bars" }, r.by_category.map((c) => h("div", { class: "rp-bar" }, h("span", {}, label(c.category)),
          h("i", { style: { width: `${Math.max(4, (Number(c.gross_cents) / catMax) * 100)}%` } }), h("b", {}, eur(c.gross_cents))))) : emptyNote("Sem trabalhos faturados neste mês."),
        h("h3", { class: "serif" }, "Maiores clientes"),
        r.top_clients.length ? h("div", { class: "rp-clients" }, r.top_clients.map((c) => h("div", {}, h("span", {}, c.name), h("b", {}, eur(c.gross_cents))))) : emptyNote("—"))),
    h("div", { class: "card" }, h("h3", { class: "serif" }, `Trabalhos faturados em ${MONTHS[Number(key.slice(5)) - 1]}`),
      table(["Nº", "Cliente", "Pronto em", "Pagamento", { t: "Valor", r: true }], jobsList.map((j) => ({
        onClick: () => openJob({ jobId: j.id }),
        cells: [{ t: orderNo(j.reference), b: true }, j.client_name, fmtDate(j.ready_on), j.paid ? "Pago" : "Por pagar", moneyCell(j.gross_cents)],
      })), { empty: "Nenhum trabalho passou a «Completo» neste mês." })));
}

/* Relatório em PDF (o browser guarda a página como PDF). */
async function printReport(r, key) {
  const area = document.getElementById("print-area") || h("div", { id: "print-area" });
  if (!area.parentNode) document.body.append(area);
  clear(area);
  const billed = Number(r.billed_cents), goal = Number(r.goal_cents), prev = reportBase(r), ch = pctChange(billed, prev);
  const logo = h("img", { src: "assets/logo.svg", alt: "whiteprints", class: "pq-logo" });
  area.append(
    h("div", { class: "pq-head" }, logo, h("div", { class: "pq-meta" }, h("div", { class: "pq-title" }, "Relatório mensal"), h("b", {}, monthName(key)), h("div", {}, `Emitido em ${fmtDateFull(todayISO())}`))),
    h("table", { class: "pq-totals rp-sum" },
      h("tr", {}, h("td", {}, "Faturado (com IVA)"), h("td", { class: "r" }, eur(billed))),
      h("tr", {}, h("td", {}, `${r.is_current ? "Mês anterior, até ao mesmo dia" : "Mês anterior"}${ch == null ? "" : ` (${ch >= 0 ? "+" : "−"}${Math.abs(ch)} %)`}`), h("td", { class: "r" }, eur(prev))),
      h("tr", {}, h("td", {}, "Objetivo"), h("td", { class: "r" }, `${eur(goal)} · ${goal > 0 ? Math.round((billed / goal) * 100) : 0} %`)),
      h("tr", {}, h("td", {}, "Trabalhos faturados"), h("td", { class: "r" }, String(r.jobs_count))),
      h("tr", {}, h("td", {}, "Valor médio por trabalho"), h("td", { class: "r" }, eur(r.avg_cents)))),
    h("h3", { class: "rp-h" }, "Últimos 12 meses"), reportChart(r.series, key),
    h("h3", { class: "rp-h" }, "Por categoria"),
    h("table", { class: "pq-lines" }, h("tbody", {}, r.by_category.map((c) => h("tr", {}, h("td", {}, label(c.category)), h("td", { class: "r" }, eur(c.gross_cents)))))),
    h("h3", { class: "rp-h" }, "Maiores clientes"),
    h("table", { class: "pq-lines" }, h("tbody", {}, r.top_clients.map((c) => h("tr", {}, h("td", {}, c.name), h("td", { class: "r" }, `${c.jobs} trabalho(s)`), h("td", { class: "r" }, eur(c.gross_cents)))))),
    h("h3", { class: "rp-h" }, "Trabalhos faturados"),
    h("table", { class: "pq-lines" },
      h("thead", {}, h("tr", {}, h("th", {}, "Nº"), h("th", {}, "Cliente"), h("th", {}, "Pronto em"), h("th", { class: "r" }, "Valor"))),
      h("tbody", {}, r.jobs.map((j) => h("tr", {}, h("td", {}, orderNo(j.reference)), h("td", {}, j.client_name), h("td", {}, fmtDate(j.ready_on)), h("td", { class: "r" }, eur(j.gross_cents)))))),
    h("div", { class: "pq-foot" }, `${COMPANY.name} · ${COMPANY.place} · ${COMPANY.web}`));
  try { await logo.decode(); } catch { /* sem logótipo, imprime na mesma */ }
  await new Promise((res) => setTimeout(res, 250));
  const old = document.title;
  document.title = `Relatório ${key}`;
  const done = () => { document.title = old; window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  window.print();
}

/* ---------- Catálogo ---------- */
F.catalog = { q: "" };
async function pageCatalog(root) {
  const items = await API.catalog(false);
  const missing = items.filter((c) => c.active && !c.unit_price_cents).length;
  const host = h("div");
  const draw = () => {
    clear(host);
    const rows = items.filter((c) => matches(F.catalog.q, c.name, c.category, c.unit));
    host.append(table(["Serviço / produto", "Categoria", { t: "Preço", r: true }, ""], rows.map((c) => ({
      onClick: async () => { if (await editCatalogItem(c)) refresh(); },
      cells: [{ node: h("span", {}, c.name, c.active ? null : h("span", { class: "tag", style: { marginLeft: "8px" } }, "Inativo")), b: true }, label(c.category), c.unit_price_cents ? moneyCell(c.unit_price_cents) : { t: "por definir", r: true, c: "danger" },
        { node: moreMenu([["Apagar item…", async () => {
          if (await confirmDialog("Apagar item", `Apagar «${c.name}» do catálogo? Os orçamentos e trabalhos que já o usam não mudam.`, { yes: "Apagar", danger: true })
            && (await run(() => API.remove("catalog_items", c.id))).ok) refresh();
        }, true]]) }],
    })), { empty: items.length ? "Nenhum item corresponde." : "O catálogo está vazio." }));
  };
  root.append(pageHeader("Catálogo", btn("+ Novo item", async () => { if (await editCatalogItem(null)) refresh(); }, "primary")),
    catalogSwitch("catalogo"),
    missing ? h("p", { class: "notice" }, `${missing} item(ns) ativo(s) ainda sem preço. Clique num item para definir o preço — é o que aparece nos trabalhos e orçamentos.`) : null,
    h("div", { class: "filters" }, searchBox("Procurar no catálogo…", F.catalog.q, (v) => { F.catalog.q = v; draw(); })), host);
  draw();
}

/* ---------- Ficheiros (todos os ficheiros: recentes e por cliente) ---------- */
F.files = { view: "recentes", client: null, q: "", page: 0 };
const PAGE_SIZE = 10;
async function pageFiles(root) {
  const [allFiles, clients] = await Promise.all([API.files(null, null), API.clients()]);
  const files = allFiles.filter((f) => f.kind !== "fatura");
  const names = new Map(clients.map((c) => [c.id, c.name]));
  const host = h("div"), pillsHost = h("div", { class: "pills" });
  const VIEWS = [["recentes", "Recentes"], ["clientes", "Por cliente"], ["arte final", "Artes finais"], ["prova", "Provas"]];
  const openFile = (f) => run(() => openStored(f.storage_path, f.name, false));
  const draw = () => {
    const f = F.files;
    clear(host);
    if (f.view === "clientes" && f.client == null) {
      const by = new Map();
      files.forEach((x) => by.set(x.client_id, (by.get(x.client_id) || 0) + 1));
      const tiles = [...by.entries()].map(([id, n]) => ({ id, n, name: names.get(id) || "Sem cliente" })).filter((t) => matches(f.q, t.name)).sort((a, b) => a.name.localeCompare(b.name, "pt"));
      host.append(tiles.length ? h("div", { class: "f-tiles" }, tiles.map((t) => h("button", { type: "button", class: "f-tile", onclick: () => { f.client = t.id; f.page = 0; draw(); } }, h("b", {}, t.name), h("span", {}, `${t.n} ficheiro${t.n === 1 ? "" : "s"}`))))
        : emptyNote("Ainda não há ficheiros. Junta-os na ficha de um cliente ou de um trabalho."));
      return;
    }
    let rows = files.filter((x) => (f.client == null || x.client_id === f.client) && (f.view !== "arte final" && f.view !== "prova" || x.kind === f.view)
      && matches(f.q, x.name, names.get(x.client_id), x.job_ref ? orderNo(x.job_ref) : ""));
    const onlyRecent = f.view === "recentes" && f.client == null && !f.q;      // «Recentes»: só as 10 mais recentes, sem páginas
    const pages = onlyRecent ? 1 : Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    if (f.page >= pages) f.page = pages - 1;
    rows = onlyRecent ? rows.slice(0, PAGE_SIZE) : rows.slice(f.page * PAGE_SIZE, (f.page + 1) * PAGE_SIZE);
    if (f.client != null) host.append(h("p", { class: "muted", style: { marginBottom: "10px" } }, btn(`← Todos os clientes`, () => { f.client = null; f.page = 0; draw(); }, "flat"), ` ${names.get(f.client) || ""}`));
    host.append(table(["Ficheiro", "Cliente", "Trabalho", "Tipo", { t: "Quando", r: true }], rows.map((x) => ({
      onClick: () => openFile(x),
      cells: [{ t: x.name, b: true }, { node: h("a", { href: `#/clientes/${x.client_id}`, class: "muted", onclick: (e) => e.stopPropagation() }, names.get(x.client_id) || "—") },
        x.job_ref ? orderNo(x.job_ref) : "—", { node: h("span", {}, label(x.kind), x.approved ? h("span", { class: "tag ok", style: { marginLeft: "8px" } }, "Aprovado") : null) },
        { t: fmtDate(isoOfTimestamp(x.created_at)), r: true, c: "muted" }],
    })), { empty: files.length ? "Nenhum ficheiro corresponde." : "Ainda não há ficheiros. Junta-os na ficha de um cliente ou de um trabalho." }),
      pages > 1 ? h("div", { class: "pager" }, btn("‹ Anterior", () => { f.page--; draw(); }, "flat", { disabled: f.page === 0 }), h("span", { class: "pg-n" }, `${f.page + 1} / ${pages}`),
        btn("Seguinte ›", () => { f.page++; draw(); }, "flat", { disabled: f.page >= pages - 1 })) : null);
  };
  const drawPills = () => {
    const f = F.files;
    clear(pillsHost).append(VIEWS.map(([v, t]) => h("button", { type: "button", class: "pill-btn" + (f.view === v ? " on" : ""), onclick: () => { f.view = v; f.client = null; f.page = 0; drawPills(); draw(); } }, t)),
      h("span", { class: "spacer" }), searchBox("Pesquisar ficheiro…", f.q, (v) => { f.q = v; f.page = 0; draw(); }));
  };
  const upload = async () => {
    const vals = await formDialog({ title: "Carregar ficheiro", ok: "Continuar", required: ["client_id"], values: {},
      intro: "Escolhe o cliente: os ficheiros juntam-se na ficha dele (separador Ficheiros).",
      fields: [{ key: "client_id", label: "Cliente", type: "select", options: clients.map((c) => ({ label: c.name, value: c.id })) }] });
    if (vals && vals.client_id) { F.clientTab = "Ficheiros"; location.hash = `#/clientes/${vals.client_id}`; }
  };
  root.append(pageHeader("Ficheiros", btn("Carregar ficheiro", upload, "primary")), pillsHost, host);
  drawPills(); draw();
}

/* ---------- pesquisa global (⌘K) ---------- */
async function openSearch() {
  if (document.querySelector("dialog.gs")) return;
  let data = null;
  const dlg = h("dialog", { class: "gs" });
  const input = h("input", { type: "search", placeholder: "Pesquisar clientes, trabalhos e ficheiros…", autocomplete: "off", "aria-label": "Pesquisar" });
  const res = h("div", { class: "gs-res" });
  dlg.append(input, res, h("div", { class: "gs-hint" }, "↑ ↓ para escolher · Enter para abrir · Esc para fechar"));
  dlg.addEventListener("close", () => dlg.remove());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  document.body.append(dlg); dlg.showModal(); input.focus();
  const hl = (text, q) => { const t = String(text ?? ""), i = q ? t.toLowerCase().indexOf(q.toLowerCase()) : -1;
    return i < 0 ? t : [t.slice(0, i), h("mark", {}, t.slice(i, i + q.length)), t.slice(i + q.length)]; };
  let items = [], sel = 0;
  const go = (it) => { dlg.close(); it.run(); };
  const draw = () => {
    clear(res); items = [];
    const q = input.value.trim();
    if (!q || !data) { if (q && !data) res.append(h("p", { class: "muted", style: { padding: "14px 0" } }, "A carregar…")); return; }
    const groups = [
      ["Clientes", data.clients.filter((c) => matches(q, c.name, c.email, c.phone, c.tax_id)).slice(0, 5).map((c) => ({ main: c.name, sub: c.phone || c.email || "", run: () => { location.hash = `#/clientes/${c.id}`; } }))],
      ["Trabalhos", data.jobs.filter((j) => matches(q, j.client_name, j.reference, "#" + j.reference, j.notes)).slice(0, 5).map((j) => ({ main: `${orderNo(j.reference)} · ${j.client_name}`, sub: "", tag: j.on_hold ? "Stand-by" : j.status, run: () => openJob({ jobId: j.id }) }))],
      ["Ficheiros", data.files.filter((f) => matches(q, f.name)).slice(0, 5).map((f) => ({ main: f.name, sub: data.names.get(f.client_id) || "", run: () => run(() => openStored(f.storage_path, f.name, false)) }))],
    ];
    groups.forEach(([g, list]) => { if (!list.length) return;
      res.append(h("div", { class: "gs-g" }, g));
      list.forEach((it) => { const k = items.length; items.push(it);
        res.append(h("div", { class: "gs-i" + (k === sel ? " sel" : ""), onclick: () => go(it), onmousemove: () => { if (sel !== k) { sel = k; draw2(); } } },
          h("b", {}, hl(it.main, q)), it.sub ? h("i", {}, hl(it.sub, q)) : null, h("span", { class: "sp" }), it.tag ? h("span", { class: "tag" }, it.tag) : null)); });
    });
    if (!items.length) res.append(h("p", { class: "muted", style: { padding: "14px 0" } }, "Nada encontrado."));
  };
  const draw2 = () => res.querySelectorAll(".gs-i").forEach((el, k) => el.classList.toggle("sel", k === sel));
  input.addEventListener("input", () => { sel = 0; draw(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); dlg.close(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(sel + 1, items.length - 1); draw2(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(sel - 1, 0); draw2(); }
    else if (e.key === "Enter" && items[sel]) { e.preventDefault(); go(items[sel]); }
  });
  const r = await run(async () => { const [clients, jobs, files] = await Promise.all([API.clients(), API.jobs(), API.files(null, null)]); return { clients, jobs, files: files.filter((f) => f.kind !== "fatura"), names: new Map(clients.map((c) => [c.id, c.name])) }; });
  if (r.ok) { data = r.value; draw(); }
}


/* ---------- Faturas (todas as faturas: mais recentes e por cliente) ---------- */
F.invoices = { q: "" };
async function pageInvoices(root) {
  const [allFiles, clients] = await Promise.all([API.files(null, null), API.clients()]);
  const files = allFiles.filter((f) => f.kind === "fatura");
  const names = new Map(clients.map((c) => [c.id, c.name]));
  const host = h("div");
  const draw = () => {
    const q = F.invoices.q.trim();
    clear(host);
    let rows = files.filter((x) => matches(q, x.name, names.get(x.client_id), x.job_ref ? orderNo(x.job_ref) : ""));
    const recent = !q;
    if (recent) rows = rows.slice(0, 5);
    const oneClient = q && new Set(rows.map((x) => x.client_id)).size === 1;
    host.append(h("p", { class: "sec-sub" }, recent ? "Mais recentes" : oneClient ? `${names.get(rows[0].client_id)} · ${rows.length} fatura${rows.length === 1 ? "" : "s"}` : `${rows.length} resultado${rows.length === 1 ? "" : "s"}`),
      table(["Data", "Fatura", "Cliente", "Trabalho", ""], rows.map((x) => ({
        onClick: () => run(() => openStored(x.storage_path, x.name, false)),
        cells: [{ t: fmtDate(isoOfTimestamp(x.created_at)), c: "muted" }, { t: x.name, b: true },
          { node: h("a", { href: `#/clientes/${x.client_id}`, onclick: (e) => e.stopPropagation() }, names.get(x.client_id) || "—") },
          x.job_ref ? orderNo(x.job_ref) : { node: h("span", { class: "tag" }, "Só cliente") },
          { node: moreMenu([["Abrir", () => run(() => openStored(x.storage_path, x.name, false))], ["Descarregar", () => run(() => openStored(x.storage_path, x.name, true))],
            ...(x.job_id ? [["Abrir trabalho", () => openJob({ jobId: x.job_id })]] : []),
            null,
            ["Remover fatura…", async () => {
              if (await confirmDialog("Remover fatura", `Remover «${x.name}»? O ficheiro é apagado da cloud.`, { yes: "Remover", danger: true }) && (await run(() => removeStoredFile(x))).ok) refresh();
            }, true]]) }],
      })), { empty: files.length ? "Nenhuma fatura corresponde." : "Ainda não há faturas. Carregue a primeira em «+ Carregar fatura»." }),
      recent && files.length > 5 ? h("p", { class: "muted", style: { marginTop: "14px" } }, "Para ver as outras, procure o cliente.") : null);
  };
  root.append(pageHeader("Faturas", btn("+ Carregar fatura", async () => { if (await uploadInvoiceDialog(clients)) refresh(); }, "primary")),
    h("div", { class: "filters" }, searchBox("Procurar cliente ou fatura…", F.invoices.q, (v) => { F.invoices.q = v; draw(); })), host);
  draw();
}

/* Carregar uma fatura: ficheiro + cliente + (opcional) trabalho. Sem trabalho fica só ligada ao cliente. */
async function uploadInvoiceDialog(clients) {
  if (!clients.length) { inform("Faturas", "Crie primeiro um cliente (ecrã Clientes)."); return false; }
  return (await openModal({
    title: "Carregar fatura",
    body: (close) => {
      const file = h("input", { type: "file", accept: "application/pdf,image/*,.xml" });
      const cli = h("select", {}, h("option", { value: "" }, "— escolha o cliente —"), clients.map((c) => h("option", { value: c.id }, c.name)));
      const job = h("select", { disabled: true }, h("option", { value: "" }, "— só ao cliente (geral) —"));
      const err = h("p", { class: "form-error", hidden: true });
      let jobs = [];
      cli.addEventListener("change", async () => {
        clear(job); job.append(h("option", { value: "" }, "— só ao cliente (geral) —")); jobs = []; job.disabled = !cli.value;
        if (!cli.value) return;
        const r = await run(() => API.jobs(Number(cli.value))); if (!r.ok) return;
        jobs = r.value; jobs.forEach((j) => job.append(h("option", { value: j.id }, `${orderNo(j.reference)}${j.cats && j.cats.length ? " · " + j.cats.map(label).join(" · ") : ""}`)));
      });
      const send = async () => {
        err.hidden = true;
        if (!file.files[0]) { err.textContent = "Escolha o ficheiro da fatura."; err.hidden = false; return; }
        if (!cli.value) { err.textContent = "Escolha o cliente."; err.hidden = false; return; }
        const client = clients.find((c) => c.id === Number(cli.value));
        const r = await run(async () => { toast("A enviar…"); await uploadFiles([file.files[0]], { client, jobs, jobId: job.value ? Number(job.value) : null, kind: "fatura", approved: false, existing: [] }); });
        if (r.ok) { toast("Fatura carregada."); close(true); }
      };
      return h("div", { class: "modal-body" },
        h("label", { class: "field" }, h("span", { class: "lab" }, "Ficheiro"), file),
        h("label", { class: "field" }, h("span", { class: "lab" }, "Cliente *"), cli),
        h("label", { class: "field" }, h("span", { class: "lab" }, "Trabalho (opcional)"), job),
        h("p", { class: "muted" }, "Se não escolher trabalho, a fatura fica só ligada ao cliente."), err,
        h("div", { class: "modal-foot" }, h("div", { class: "spacer" }), btn("Cancelar", () => close(false)), btn("Carregar", send, "primary")));
    },
  })) === true;
}
