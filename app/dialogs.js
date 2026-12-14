"use strict";
/* =============================================================================
   whiteprints · janelas: formulários, editor de linhas, ficheiros, trabalho (com impressão do orçamento)
   ============================================================================= */

const S = { users: [], me: null, email: "" };   // estado global leve
const userOptions = () => S.users.map((u) => ({ label: u.name, value: u.id }));
const clientOptions = (clients) => clients.map((c) => ({ label: c.name, value: c.id }));
const priorityOptions = () => Object.entries(PRIORITIES).map(([k, v]) => ({ label: v, value: Number(k) }));
const refresh = () => (window.renderPage ? window.renderPage() : null);

/* ---------- clientes, contactos ---------- */
async function editClient(client) {
  const vals = await formDialog({
    title: client ? "Editar cliente" : "Novo cliente", values: client || { source: "outro", status: "lead", auto_emails: true }, required: ["name"], validate: checkPhone,
    fields: [
      { key: "name", label: "Nome" }, { key: "tax_id", label: "NIF" }, { key: "email", label: "Email" },
      { key: "phone", label: "Telefone" }, { key: "address", label: "Morada" },
      { key: "source", label: "Como chegou", type: "select", options: opts(CLIENT_SOURCES) },
      { key: "status", label: "Estado", type: "select", options: opts(CLIENT_STATUSES) },
      { key: "auto_emails", label: "Emails automáticos", type: "checkbox", text: "Enviar emails automáticos" },
      { key: "vendus_ref", label: "Ref. no Vendus" }, { key: "notes", label: "Notas", type: "textarea" },
    ],
  });
  if (!vals) return null;
  const r = await run(() => API.save("clients", client ? { id: client.id, ...vals } : vals));
  return r.ok ? r.value.id : null;
}

async function editContact(clientId, contact) {
  const vals = await formDialog({
    title: contact ? "Editar contacto" : "Novo contacto", values: contact || {}, required: ["name"], validate: checkPhone,
    fields: [
      { key: "name", label: "Nome" }, { key: "role", label: "Cargo" }, { key: "email", label: "Email" },
      { key: "phone", label: "Telefone" }, { key: "is_primary", label: "Principal", type: "checkbox", text: "Contacto principal deste cliente" },
    ],
  });
  if (!vals) return false;
  return (await run(() => API.save("contacts", contact ? { id: contact.id, ...vals } : { client_id: clientId, ...vals }))).ok;
}

/* ---------- tarefas ---------- */
async function editTask(task, defaults) {
  const [jobs, clients] = await Promise.all([API.jobs(), API.clients()]).catch(() => [[], []]);
  const values = { priority: 2, status: "por fazer", assignee_id: S.me && S.me.id, ...(defaults || {}), ...(task || {}) };
  const vals = await formDialog({
    title: task ? "Editar tarefa" : "Nova tarefa", values, required: ["title"],
    onDelete: task ? () => confirmDialog("Apagar tarefa", `Apagar «${task.title}»?`, { yes: "Apagar", danger: true }) : null,
    fields: [
      { key: "title", label: "Tarefa" }, { key: "description", label: "Detalhes", type: "textarea" },
      { key: "due_date", label: "Prazo", type: "date" },
      { key: "priority", label: "Prioridade", type: "select", options: priorityOptions() },
      { key: "status", label: "Estado", type: "select", options: opts(TASK_STATUSES) },
      { key: "assignee_id", label: "Responsável", type: "select", none: "—", options: userOptions() },
      { key: "job_id", label: "Trabalho", type: "select", none: "—", options: jobs.map((j) => ({ label: `${orderNo(j.reference)} · ${j.client_name}`, value: j.id })) },
      { key: "client_id", label: "Cliente", type: "select", none: "—", options: clientOptions(clients) },
    ],
  });
  if (vals === null) return false;
  if (vals === DELETE) return (await run(() => API.remove("tasks", task.id))).ok;
  vals.completed_at = vals.status === "feito" ? ((task && task.completed_at) || todayISO()) : null;
  return (await run(() => API.save("tasks", task ? { id: task.id, ...vals } : vals))).ok;
}

/* ---------- catálogo ---------- */
async function editCatalogItem(item) {
  const vals = await formDialog({
    title: item ? "Editar item" : "Novo item", required: ["name"],
    values: item || { category: "impressao", unit: "un", vat_rate: 0, unit_price_cents: 0, active: true },
    validate: (v) => (v.vat_rate == null || v.vat_rate < 0 || v.vat_rate > 100 ? "O IVA tem de estar entre 0 e 100." : null),
    onDelete: item ? () => confirmDialog("Apagar item", `Apagar «${item.name}» do catálogo? Os orçamentos e trabalhos que já o usam não mudam.`, { yes: "Apagar", danger: true }) : null,
    fields: [
      { key: "name", label: "Nome" }, { key: "category", label: "Categoria", type: "select", options: opts(CATEGORIES) },
      { key: "unit", label: "Unidade" }, { key: "unit_price_cents", label: "Preço unitário (€)", type: "money" },
      { key: "vat_rate", label: "IVA %", type: "number" }, { key: "description", label: "Descrição", type: "textarea" },
      { key: "active", label: "Ativo", type: "checkbox", text: "Aparece nos orçamentos" },
    ],
  });
  if (!vals) return false;
  if (vals === DELETE) return (await run(() => API.remove("catalog_items", item.id))).ok;
  vals.unit = vals.unit || "un";
  return (await run(() => API.save("catalog_items", item ? { id: item.id, ...vals } : vals))).ok;
}

/* ---------- editor de linhas (itens de trabalhos e orçamentos) ---------- */
function linesEditor({ catalog, lines, readOnly, defaultCat, onChange }) {
  let ready = false; const changed = (now) => { if (ready && onChange && !locked) onChange(now); };
  const tbody = h("tbody");
  const totalsEl = h("div", { class: "totals" });
  const sel = h("select", { class: "catalog-select" }, catalog.map((c) =>
    h("option", { value: c.id }, c.name + (c.unit_price_cents ? " — " + eur(c.unit_price_cents) : ""))));
  const headers = ["Descrição", "Especificações", "Categoria", "Qtd", "Preço unit. (€)", "IVA %"];
  let locked = !!readOnly;

  const inp = (cls, value, extra) => h("input", { class: cls, type: "text", value, autocomplete: "off", disabled: locked, oninput: () => { recalc(); changed(false); }, ...(extra || {}) });
  /* Categoria da linha: vem do catálogo; nas linhas livres escolhe-se à mão (fica destacada até escolher). */
  const catSel = (value, catalogLine) => {
    const s = h("select", { class: "f-cat", disabled: locked, "aria-label": "Categoria da linha" },
      h("option", { value: "" }, "— escolher"), ITEM_CATS.map((c) => h("option", { value: c }, label(c))));
    s.value = value || "";
    const mark = () => s.classList.toggle("need", !s.value && !locked);
    s.addEventListener("change", () => { mark(); recalc(); changed(false); });
    s._mark = mark; mark();
    return s;
  };
  function addLine(line, focus) {
    const l = line || {};
    const tr = h("tr", {},
      h("td", {}, inp("f-desc", l.description || "", { placeholder: "Descrição" })),
      h("td", {}, inp("f-specs", l.specs || "", { placeholder: "Especificações" })),
      h("td", { class: "cat", "data-l": "Categoria" }, catSel(l.category || (l.catalog_item_id != null ? "outro" : (defaultCat || "")))),
      h("td", { class: "num sm", "data-l": "Qtd" }, inp("f-qty r", numText(l.quantity ?? 1), { inputMode: "decimal" })),
      h("td", { class: "num", "data-l": "Preço (€)" }, inp("f-price r", centsText(l.unit_price_cents || 0), { inputMode: "decimal" })),
      h("td", { class: "num sm", "data-l": "IVA %" }, inp("f-vat r", numText(l.vat_rate ?? 0), { inputMode: "decimal" })),
      h("td", { class: "x" }, h("button", { type: "button", class: "icon", title: "Remover linha", "aria-label": "Remover linha", disabled: locked, onclick: () => { tr.remove(); recalc(); changed(true); } }, "×")));
    tr._catalogId = l.catalog_item_id ?? null;
    tbody.append(tr);
    recalc();
    if (focus) tr.querySelector(".f-desc").focus();
    changed(true);
  }
  function read(strict) {
    const out = [];
    [...tbody.children].forEach((tr, i) => {
      const v = (c) => tr.querySelector(c).value.trim();
      const desc = v(".f-desc");
      const emptyRow = !desc && !v(".f-specs") && !v(".f-price").replace(/[0,.\s]/g, "");
      if (emptyRow) return;
      if (!desc) throw new Error(`Linha ${i + 1}: falta a descrição.`);
      try {
        const line = {
          description: desc, specs: v(".f-specs") || null, quantity: parseNumber(v(".f-qty") || "1"),
          unit_price_cents: parseEur(v(".f-price")), vat_rate: parseNumber(v(".f-vat") || "0"), catalog_item_id: tr._catalogId,
          category: tr.querySelector(".f-cat").value,
        };
        out.push(line);
      } catch { throw new Error(`Linha ${i + 1}: confirme a quantidade, os preços e o IVA.`); }
      if (strict && !out[out.length - 1].category) throw new Error(`Linha ${i + 1}: escolha a categoria (Design, Impressão, Mão de obra ou Outro).`);
    });
    return out;
  }
  function recalc() {
    let t;
    try { t = totalsOf(read()); } catch { t = null; }
    clear(totalsEl);
    if (!t) { totalsEl.append(h("span", { class: "danger" }, "Há valores por corrigir nas linhas.")); return; }
    totalsEl.append(h("span", {}, "Sem IVA ", h("b", {}, eur(t.net_cents))), h("span", {}, "IVA ", h("b", {}, eur(t.vat_cents))),
      h("span", {}, "Total ", h("b", { class: "big" }, eur(t.gross_cents))));
  }
  function setLocked(v) {
    locked = v;
    el.classList.toggle("locked", v);
    el.querySelectorAll("input,select,button.icon,.bar .btn").forEach((n) => { n.disabled = v; });
    el.querySelectorAll(".f-cat").forEach((n) => n._mark && n._mark());
  }
  const bar = h("div", { class: "bar" },
    catalog.length ? sel : null,
    catalog.length ? btn("+ Do catálogo", () => {
      const c = catalog.find((x) => String(x.id) === sel.value);
      if (c) addLine({ description: c.name, quantity: 1, unit_price_cents: c.unit_price_cents, vat_rate: c.vat_rate, catalog_item_id: c.id, category: itemCatOf(c.category) });
    }) : null,
    btn("+ Linha livre", () => addLine(null, true)));
  const el = h("div", { class: "lines" }, bar,
    h("div", { class: "table-wrap" }, h("table", { class: "data lines-table" },
      h("thead", {}, h("tr", {}, headers.map((x, i) => h("th", { class: i >= 3 ? "r" : "" }, x)), h("th", {}))), tbody)),
    totalsEl);
  (lines || []).forEach((l) => addLine(l));
  if (!(lines || []).length) recalc();
  if (locked) setLocked(true);
  ready = true;
  return { el, getLines: () => read(true), setLocked, hasCategory: (c) => [...el.querySelectorAll(".f-cat")].some((s) => s.value === c) };
}

/* ---------- ficheiros (no armazenamento privado do Supabase) ---------- */
/* Abrir um ficheiro guardado: «download» descarrega; senão mostra uma pré-visualização grande dentro da app
   (imagem ou PDF) com atalhos para abrir noutro separador ou descarregar. */
async function openStored(path, name, download) {
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(path, download ? 120 : 900, download ? { download: name } : undefined);
  if (error || !data) throw new Error(friendly(error || "Ficheiro não encontrado."));
  if (download) { const a = h("a", { href: data.signedUrl, download: name }); document.body.append(a); a.click(); a.remove(); return; }
  const url = data.signedUrl, ext = (String(name).split(".").pop() || "").toLowerCase();
  const isImg = ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "heic"].includes(ext), isPdf = ext === "pdf";
  openModal({ title: name, wide: true, body: (close) => h("div", { class: "preview modal-body" }, h("div", {},
    isImg ? h("div", { class: "pv-img" }, h("img", { src: url, alt: name }))
      : isPdf ? h("iframe", { class: "pv-pdf", src: url, title: name })
        : h("p", { class: "muted", style: { padding: "24px 0" } }, "Este tipo de ficheiro não tem pré-visualização. Abra-o noutro separador ou descarregue-o.")),
    h("div", { class: "modal-foot" }, h("div", { class: "spacer" }),
      h("a", { class: "btn", href: url, target: "_blank", rel: "noopener" }, "Abrir noutro separador"),
      btn("Descarregar", () => run(() => openStored(path, name, true))), btn("Fechar", () => close(null), "primary")) ) });
}

async function uploadFiles(fileList, { client, jobs, jobId, kind, approved, existing }) {
  const job = jobs.find((j) => j.id === jobId);
  const folder = `${client.id}-${slug(client.name)}/${job ? job.reference : "geral"}`;
  let n = 0;
  for (const file of fileList) {
    const path = `${folder}/${Date.now()}-${n++}-${slug(file.name)}`;
    const up = await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
    if (up.error) throw new Error(`«${file.name}»: ${friendly(up.error)}`);
    const version = 1 + Math.max(0, ...existing.filter((f) => f.name === file.name && (f.job_id ?? null) === (jobId ?? null)).map((f) => f.version));
    try {
      await API.save("files", { client_id: client.id, job_id: jobId ?? null, name: file.name, kind, storage_path: path, version, approved: !!approved, uploaded_by: S.me ? S.me.id : null });
    } catch (e) { await sb.storage.from(BUCKET).remove([path]); throw e; }
  }
}

async function removeStoredFile(f) {
  const res = await API.deleteFile(f.id);
  if (res && res.storage_path && res.remaining === 0) await sb.storage.from(BUCKET).remove([res.storage_path]);
}

/* Painel de ficheiros de um cliente (todos os trabalhos) ou de um trabalho. */
function filesPanel({ client, jobId }) {
  const host = h("div", { class: "files-panel" });
  const picker = h("input", { type: "file", multiple: true, hidden: true });
  let rows = [];

  async function load() {
    const r = await run(() => API.files(jobId ? null : client.id, jobId || null));
    if (!r.ok) return;
    rows = r.value.filter((f) => f.kind !== "fatura");   // as faturas têm bloco próprio no trabalho
    draw();
  }
  async function add(files) {
    if (!files.length) return;
    const jobs = jobId ? [] : await API.jobs(client.id);
    const vals = await formDialog({
      title: "Adicionar ficheiros", ok: "Enviar", values: { kind: "outro", approved: false },
      intro: `${files.length} ficheiro(s): ${[...files].map((f) => f.name).join(", ")}`,
      fields: [
        { key: "kind", label: "Tipo", type: "select", options: opts(FILE_KINDS.filter((k) => k !== "fatura")) },
        ...(jobId ? [] : [{ key: "job_id", label: "Trabalho", type: "select", none: "— sem trabalho (geral)", options: jobs.map((j) => ({ label: `${orderNo(j.reference)} · ${j.client_name}`, value: j.id })) }]),
        { key: "approved", label: "Aprovado", type: "checkbox", text: "Já está aprovado (arte final aprovada é copiada ao repetir um trabalho)" },
      ],
    });
    if (!vals) return;
    const allJobs = jobId ? await API.jobs(client.id) : jobs;
    const r = await run(async () => {
      toast("A enviar…");
      await uploadFiles(files, { client, jobs: allJobs, jobId: jobId || vals.job_id, kind: vals.kind, approved: vals.approved, existing: rows });
    });
    if (r.ok) toast("Ficheiros adicionados.");
    await load();
  }
  picker.addEventListener("change", () => { const f = [...picker.files]; picker.value = ""; add(f); });

  function draw() {
    clear(host);
    host.append(h("div", { class: "toolbar" }, btn("+ Adicionar ficheiros…", () => picker.click(), "primary"), h("span", { class: "muted" },
      "Ficam guardados em segurança na cloud, organizados por cliente e trabalho."), picker));
    const linked = !jobId;
    const headers = ["Ficheiro", "Tipo"].concat(linked ? ["Ligado a"] : [], ["Versão", "Aprovado", "Adicionado", ""]);
    host.append(table(headers, rows.map((f) => ({
      cells: [
        { t: f.name, b: true }, label(f.kind), ...(linked ? [f.job_ref ? orderNo(f.job_ref) : "—"] : []), { t: `v${f.version}`, r: true },
        f.approved ? { t: "✓ Aprovado", c: "ok", b: true } : { t: "—", c: "muted" }, fmtDate(isoOfTimestamp(f.created_at)),
        { node: h("span", { class: "row-actions" },
          btn("Abrir", async () => { const r = await run(() => openStored(f.storage_path, f.name, false)); void r; }),
          btn("Descarregar", async () => { await run(() => openStored(f.storage_path, f.name, true)); }),
          btn(f.approved ? "Desaprovar" : "Aprovar", async () => { if ((await run(() => API.save("files", { id: f.id, approved: !f.approved }))).ok) load(); }),
          btn("Remover", async () => {
            if (!(await confirmDialog("Remover ficheiro", `Remover «${f.name}»? O ficheiro é apagado da cloud.`, { yes: "Remover", danger: true }))) return;
            const r = await run(async () => {
              const res = await API.deleteFile(f.id);
              if (res && res.storage_path && res.remaining === 0) await sb.storage.from(BUCKET).remove([res.storage_path]);
            });
            if (r.ok) load();
          }, "danger")) },
      ],
    })), { empty: "Ainda não há ficheiros. Adicione briefings, provas, artes finais, contratos…" }));
  }
  draw();
  load();
  return { el: host, reload: load };
}

/* ---------- repetir trabalho ---------- */
async function repeatJobDialog(job) {
  const vals = await formDialog({
    title: `Repetir ${orderNo(job.reference)}`, ok: "Criar cópia",
    intro: "Cria um novo trabalho «Em orçamento» com os mesmos itens e a arte final aprovada. Pode ajustar quantidades e preços depois.",
    fields: [{ key: "due_date", label: "Prazo de entrega", type: "date" }],
  });
  if (!vals) return null;
  const r = await run(() => API.duplicateJob(job.id, vals.due_date));
  if (r.ok) { await inform("Trabalho criado", "A cópia foi criada em «Em orçamento»."); return r.value; }
  return null;
}

/* ---------- enviar uma mensagem ao cliente (preparada e editável; sem envio automático) ---------- */
async function emailClient(to, subject, text) {
  try {
    const { data, error } = await sb.functions.invoke("send-email", { body: { mode: "client", to, subject, text } });
    if (error) {
      let detail = error.message || String(error);
      try { const r = error.context; if (r && typeof r.text === "function") { const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* texto simples */ }
        detail = `${r.status}: ${(j && (j.error || j.message || j.msg)) || t || detail}`; } } catch { /* mantém a mensagem genérica */ }
      return { ok: false, error: detail };
    }
    if (data && data.error) return { ok: false, error: String(data.error) };
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message || String(e) }; }
}
function sendDialog({ title, text, subject, email, phone, note }) {
  return openModal({ title, body: (close) => {
    const ta = h("textarea", { rows: 10, value: text }), subj = h("input", { type: "text", value: subject || "" });
    const digits = String(phone || "").replace(/\D/g, "");
    const copy = async () => { try { await navigator.clipboard.writeText(ta.value); toast("Mensagem copiada."); } catch { ta.select(); toast("Selecione e copie (Ctrl/Cmd+C)."); } };
    return h("div", { class: "modal-body" },
      h("p", { class: note ? "" : "muted" }, note || "Reveja a mensagem antes de enviar. Pode editá-la à vontade."),
      subject != null ? h("label", { class: "field block" }, h("span", { class: "lab" }, "Assunto"), subj) : null,
      h("label", { class: "field block" }, h("span", { class: "lab" }, "Mensagem"), ta),
      h("div", { class: "modal-foot" }, btn("Fechar", () => close()), h("div", { class: "spacer" }),
        btn("Copiar", copy),
        digits ? btn("WhatsApp", () => window.open(`https://wa.me/${digits}?text=${encodeURIComponent(ta.value)}`, "_blank")) : null,
        email ? btn("Abrir no email", () => { location.href = `mailto:${email}?subject=${encodeURIComponent(subj.value)}&body=${encodeURIComponent(ta.value)}`; }) : null,
        email ? btn(note ? "Reenviar email" : "Enviar email agora", async (ev) => {
          const b = ev && ev.currentTarget; if (b) b.disabled = true;
          const r = await emailClient(email, subj.value, ta.value);
          if (r.ok) { toast("Email enviado a " + email + "."); close(); return; }
          if (b) b.disabled = false;
          await inform("Não foi possível enviar", "O email não seguiu (" + r.error + "). Pode usar «Abrir no email», «WhatsApp» ou «Copiar».");
        }, "primary") : null));
  } });
}
const FULL_NAMES = { "André": "André Preguiça", "Marina": "Marina Carvalho" };
const senderName = () => (S.me ? (FULL_NAMES[S.me.name] || S.me.name) : null);
const mySign = () => `${S.me ? (FULL_NAMES[S.me.name] || S.me.name) : ""}\nwhiteprints`;
const requestMessage = (url, name) => `Olá${name ? " " + name : ""},\n\nPara prepararmos o teu orçamento, pedimos-te que preenchas este pedido:\n${url}\n\nObrigado,\n${mySign()}`;
const quoteMessage = (job, url, total) => `Olá ${job.client_name},\n\nO orçamento #${job.reference} já está pronto. Podes vê-lo no link abaixo (é válido até ${fmtDateFull(addBusinessDays(job.quoted_on || todayISO(), QUOTE_VALID_DAYS))}):\n${url}\n\nNa própria página podes aprová-lo, recusá-lo ou sugerir outro prazo.\n\nCumprimentos,\n${mySign()}`;

/* Novo pedido para o cliente preencher: cria o trabalho («Pedido recebido») e o link. */
async function newRequestDialog() {
  const clients = await API.clients();
  const vals = await formDialog({
    title: "Novo pedido para o cliente", ok: "Criar e enviar link", values: {},
    intro: "Cria um trabalho «Pedido recebido» e um link único para o cliente preencher (só pode ser usado uma vez). Se o cliente tiver email, o link segue logo por email.",
    fields: [{ key: "client_id", label: "Cliente existente", type: "select", none: "— cliente novo —", options: clientOptions(clients) },
      { key: "name", label: "Nome do cliente novo" }, { key: "email", label: "Email do cliente novo" }],
    validate: (v) => {
      if (!v.client_id && !v.name) return "Escolha um cliente ou escreva o nome de um novo.";
      if (!v.client_id && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(v.email || "").trim())) return "Indique o email do cliente novo.";
      return null;
    },
  });
  if (!vals) return null;
  const r = await run(() => API.newRequest(vals.client_id, vals.name, vals.email && vals.email.trim()));
  if (!r.ok) return null;
  const known = clients.find((x) => x.id === vals.client_id);
  const c = known || { name: vals.name, email: vals.email && vals.email.trim() };
  const text = requestMessage(publicUrl("pedido", r.value.token), c.name), subject = "O teu pedido — whiteprints";
  let note = null;
  if (c.email) {
    const sent = await emailClient(c.email, subject, text);
    note = sent.ok ? `Enviámos o link por email a ${c.email}. Pode também enviá-lo por WhatsApp ou copiá-lo.`
                   : `O email para ${c.email} não seguiu (${sent.error}). Pode reenviar, ou usar WhatsApp / Copiar.`;
  }
  await sendDialog({ title: `Pedido #${r.value.reference} criado`, text, subject, email: c.email, phone: c.phone, note });
  return r.value.id;
}

/* Propor uma data de entrega ao cliente (envia email com a proposta). */
async function proposeDeliveryDialog(job) {
  const vals = await formDialog({
    title: `Propor entrega · ${orderNo(job.reference)}`, ok: "Propor e avisar o cliente", wide: false,
    intro: "O cliente recebe um email com esta data e pode confirmar, propor outra ou pedir que o contactemos.",
    values: { day: nextBusinessDay(todayISO()), period: "manha" },
    fields: [{ key: "day", label: "Dia", type: "date" }, { key: "period", label: "Período", type: "select", options: [{ label: "Manhã (9h–13h)", value: "manha" }, { label: "Tarde (14h–18h)", value: "tarde" }] }],
    validate: (v) => (!v.day ? "Escolha o dia." : null),
  });
  if (!vals) return false;
  const g = await run(() => API.deliveryGrid(vals.day, 1));
  const slot = g.ok && g.value[0] && g.value[0][vals.period];
  if (slot && (slot.blocked || slot.used >= 2 || !g.value[0].business) &&
      !(await confirmDialog("Período ocupado", slot.blocked ? "Esse período está bloqueado (ou não é dia útil). Propor mesmo assim?" : `Esse período já tem ${slot.used} entrega(s)/evento(s). Propor mesmo assim?`, { yes: "Propor mesmo assim", no: "Escolher outro" }))) return false;
  const r = await run(() => API.deliveryPropose(job.id, vals.day, vals.period));
  if (r.ok) toast("Proposta enviada ao cliente.");
  return r.ok;
}
const nextBusinessDay = (iso) => addBusinessDays(iso, 1);

/* ---------- janela de um trabalho ---------- */
async function openJob({ jobId, clientId } = {}) {
  let next = null;
  do {
    next = await showJob({ jobId: next || jobId, clientId });
    jobId = null;
  } while (next);
  refresh();
}

let reopenTab = null;     // separador a abrir quando um trabalho novo é guardado a meio
async function showJob({ jobId, clientId }) {
  const load = await run(async () => {
    const [clients, catalog, job] = await Promise.all([API.clients(), API.catalog(true), jobId ? API.job(jobId) : null]);
    return { clients, catalog, job };
  });
  if (!load.ok) return null;
  let { clients, catalog, job } = load.value;
  let openNext = null, closeJob = null;

  return openModal({
    title: job ? "Trabalho" : "Novo trabalho", wide: true,
    body: (close) => {
      closeJob = close;
      const F = {};
      F.client = h("select", { disabled: !!job }, clients.map((c) => h("option", { value: c.id }, c.name)));
      F.client.value = String((job && job.client_id) || clientId || (clients[0] && clients[0].id) || "");
      F.due = h("input", { type: "date", value: (job && job.due_date) || "" });
      F.owner = h("select", {}, h("option", { value: "" }, "—"), S.users.map((u) => h("option", { value: u.id }, u.name)));
      F.owner.value = String(job ? (job.owner_id ?? "") : (S.me ? S.me.id : ""));
      const payState0 = job ? (job.paid ? "pago" : (Number(job.paid_amount_cents) > 0 ? "parcial" : "por pagar")) : "por pagar";
      F.pay = h("select", {}, [["por pagar", "Por pagar"], ["parcial", "Parcialmente pago"], ["pago", "Pago"]].map(([v, t]) => h("option", { value: v }, t)));
      F.pay.value = payState0;
      F.paidAmt = h("input", { type: "text", inputMode: "decimal", placeholder: "Valor já pago (€)", value: job && !job.paid && Number(job.paid_amount_cents) > 0 ? centsText(job.paid_amount_cents) : "" });
      const payNote = h("span", { class: "muted pay-info" });
      F.notes = h("textarea", { rows: 2, value: (job && job.notes) || "" });
      let autoTimer = null, autoBusy = Promise.resolve(), autoDirty = false;
      const autoNote = h("span", { class: "muted auto-note" });
      /* Guarda só as linhas (sem mexer nos outros campos), logo que se acrescenta, remove ou edita uma linha. */
      const flushLines = () => {
        clearTimeout(autoTimer); autoTimer = null;
        if (!job || !autoDirty) return autoBusy;
        let items; try { items = editor.getLines(); } catch { return autoBusy; }   // linha incompleta: guarda quando estiver certa
        autoDirty = false;
        autoBusy = autoBusy.then(async () => {
          const r = await run(() => API.saveJobItems(job.id, items), { quiet: true });
          if (r.ok) { autoNote.textContent = "Linhas guardadas"; setTimeout(() => { if (autoNote.textContent === "Linhas guardadas") autoNote.textContent = ""; }, 2500); }
          else { autoDirty = true; autoNote.textContent = "Não foi possível guardar as linhas — carregue em Guardar"; }
        });
        return autoBusy;
      };
      const editor = linesEditor({ catalog, lines: job ? job.items : [], onChange: (now) => {
        if (!job) return;
        autoDirty = true; clearTimeout(autoTimer);
        if (now) flushLines(); else autoTimer = setTimeout(flushLines, 900);
      } });
      editor.el.querySelector(".bar").append(autoNote);
      const err = h("p", { class: "danger form-error", hidden: true });
      const problem = (t) => { err.textContent = t; err.hidden = false; };
      const grossNow = () => { try { return totalsOf(editor.getLines()).gross_cents; } catch { return null; } };
      const updatePay = () => {
        F.paidAmt.hidden = F.pay.value !== "parcial";
        payNote.textContent = "";
        if (F.pay.value === "parcial") {
          const g = grossNow(); let paid = 0;
          try { paid = parseEur(F.paidAmt.value); } catch { return; }
          if (g != null && paid > 0) payNote.textContent = `Em falta: ${eur(Math.max(g - paid, 0))} (total c/ IVA ${eur(g)})`;
        }
      };
      F.pay.addEventListener("change", updatePay); F.paidAmt.addEventListener("input", updatePay);
      editor.el.addEventListener("input", updatePay); editor.el.addEventListener("click", () => setTimeout(updatePay, 0));
      setTimeout(updatePay, 0);
      /* Linhas de design num trabalho novo → responsável por defeito: a Marina (se ainda ninguém mexeu no campo). */
      let ownerTouched = !!job;
      F.owner.addEventListener("change", () => { ownerTouched = true; });
      const designOwner = S.users.find((u) => u.name === DESIGN_OWNER_NAME);
      const syncOwner = () => { if (!ownerTouched && designOwner && editor.hasCategory("design")) F.owner.value = String(designOwner.id); };
      editor.el.addEventListener("change", syncOwner); editor.el.addEventListener("click", () => setTimeout(syncOwner, 0));

      const head = h("div", { class: "dialog-title" });
      const origin = h("p", { class: "muted" });
      const banner = h("div", { class: "pay-banner", hidden: true });
      const reqBar = h("div", { class: "req-bar", hidden: true });
      const delBar = h("div", { class: "del-bar", hidden: true });
      const holdBar = h("div", { class: "hold-bar", hidden: true });
      const stepsBar = h("div", { class: "steps" });
      const tabsBar = h("div", { class: "tabs" });
      const tabBody = h("div", { class: "tab-body" });
      let tab = reopenTab || "notas", filesP = null; reopenTab = null;

      function renderHead() {
        clear(head); clear(origin);
        if (!job) { head.append(h("h2", { class: "serif" }, "Novo trabalho")); return; }
        const order = jobOrder(job), i = order.indexOf(job.status);
        const ns = nextStatuses(job);
        const live = !job.on_hold;
        const menu = [];
        if (live && !["Completo", "Entregue", "Cancelado"].includes(job.status)) menu.push(["Pôr em stand-by", () => setHold(true)]);
        if (live && ns.skip) menu.push([`Saltar para ${ns.skip}`, () => move(ns.skip)]);
        if (live && ns.cancel) menu.push(["Cancelar trabalho", cancelJob, true]);
        if (menu.length) menu.push(null);
        menu.push(["Repetir trabalho…", doRepeat], ["Imprimir orçamento", doPrint], null, ["Apagar trabalho…", doDelete, true]);
        head.append(h("h2", { class: "serif" }, `${orderNo(job.reference)} · ${job.client_name}`),
          h("button", { type: "button", class: "client-link", title: "Abrir a ficha do cliente", "aria-label": "Abrir a ficha do cliente", onclick: () => { location.hash = `#/clientes/${job.client_id}`; closeJob(null); } }, "↗"),
          h("div", { class: "spacer" }),
          live && ns.reopen ? btn("Reabrir em «Em orçamento»", () => setStatus("Em orçamento"), "primary") : null,
          live && ns.back ? btn(`← ${ns.back}`, () => move(ns.back)) : null,
          live && ns.next ? btn(`${ns.next} →`, () => move(ns.next), "primary") : null,
          moreMenu(menu));
        clear(stepsBar);
        order.forEach((st, k) => stepsBar.append(h("span", { class: job.on_hold ? "" : st === job.status ? "cur" : k < i ? "done" : "" }, st)));
        if (job.on_hold) stepsBar.append(h("span", { class: "cur" }, "Stand-by"));
        clear(holdBar); holdBar.hidden = !job.on_hold;
        if (job.on_hold) holdBar.append(h("div", { class: "grow" }, h("b", {}, "Em stand-by"), ` desde ${job.hold_since ? fmtDateFull(job.hold_since) : "—"} · estava em «${job.status}»`,
          h("div", { class: "muted" }, "Não aparece em Atrasado, Por cobrar nem na lista principal.")), btn("▶ Retomar", () => setHold(false)));
        const bits = [];
        if (job.status === "Em orçamento" && job.quoted_on) bits.push(`Orçamento válido até ${fmtDateFull(addBusinessDays(job.quoted_on, QUOTE_VALID_DAYS))} (${QUOTE_VALID_DAYS} dias úteis)`);
        if (job.repeat_ref) bits.push(`Repete o trabalho ${orderNo(job.repeat_ref)}`);
        if (job.delivered_on) bits.push(`Entregue em ${fmtDateFull(job.delivered_on)}`);
        origin.textContent = bits.join(" · ");
        origin.hidden = !bits.length;
        renderReq(); renderDelivery();
        clear(banner); banner.hidden = true;
        const pi = payInfo(job, grossNow());
        if (pi) {
          banner.hidden = false; banner.className = "pay-banner " + (pi.overdue ? "late" : "soon");
          const paidTxt = Number(job.paid_amount_cents) > 0 ? ` (${eur(job.paid_amount_cents)} já pagos)` : "";
          banner.append(h("span", {}, h("b", {}, pi.overdue ? "Em atraso" : "Por cobrar"), pi.missing != null ? `: ${eur(pi.missing)}${paidTxt}` : "",
            pi.overdue ? ` · completo há ${pi.since} dia(s)` : ""),
            btn("Marcar como pago", async () => { if ((await run(() => API.markJobPaid(job.id))).ok) { toast("Marcado como pago."); await reload(); F.pay.value = "pago"; updatePay(); } }));
        }
      }
      function renderReq() {
        clear(reqBar); reqBar.hidden = true;
        if (!job) return;
        const client = clients.find((c) => c.id === job.client_id) || {};
        const rows = [];
        const copyLink = async (page) => { const t = job.public_token || (await run(() => API.ensureToken(job.id))).value; if (!t) return; job.public_token = t;
          try { await navigator.clipboard.writeText(publicUrl(page, t)); toast("Link copiado."); } catch { await inform("Link", publicUrl(page, t)); } };
        const sendReq = async () => { const t = job.public_token; await sendDialog({ title: "Enviar pedido ao cliente", text: requestMessage(publicUrl("pedido", t), client.name), subject: "O teu pedido — whiteprints", email: client.email, phone: client.phone }); };
        if (job.status === "Pedido recebido") {
          if (!job.request) {
            rows.push(h("div", { class: "req-line" }, h("div", { class: "grow" }, h("b", {}, "À espera do cliente"), h("div", { class: "muted" }, job.link_opened_at ? `O cliente abriu o link a ${fmtDateFull(isoOfTimestamp(job.link_opened_at))} mas ainda não enviou o pedido.` : "O cliente ainda não abriu o link.")),
              job.public_token ? [btn("Copiar link", () => copyLink("pedido")), btn("Enviar…", sendReq)] : null));
          } else {
            const r = job.request, cats = (r.cats || []).map((c) => [c.label, c.qty ? `${c.qty} un` : null, c.format, c.size].filter(Boolean).join(" · "));
            rows.push(h("div", { class: "grow" }, h("b", {}, "Pedido preenchido pelo cliente"),
              h("div", {}, cats.join("  |  ") || "—"),
              r.details ? h("div", { class: "muted" }, r.details) : null,
              h("div", { class: "muted" }, [r.name, r.email, r.phone, r.whatsapp ? "WhatsApp" : null, r.due_date ? `prazo pretendido ${fmtDateFull(r.due_date)}` : null, r.art === "design" ? "precisa de design" : "tem arte final", (r.files || []).length ? `${r.files.length} ficheiro(s)` : null].filter(Boolean).join(" · "))),
              (r.files || []).length ? h("div", { class: "req-files" }, h("span", { class: "lab" }, "Ficheiros do cliente"),
                (r.files || []).map((f) => h("button", { type: "button", class: "inv-name", title: "Ver em grande", onclick: () => run(() => openStored(f.path, f.name, false)) }, `📎 ${f.name}`))) : null,
              btn("Aplicar e passar a «Em orçamento»", async () => {
                if ((await run(() => API.applyRequest(job.id))).ok) { toast("Pedido aplicado: acrescente os preços."); openNext = job.id; closeJob(job.id); }
              }, "primary"));
          }
        } else if (job.status === "Em orçamento") {
          /* Orçamento por link: serve para trabalhos que vieram de um pedido do cliente E para trabalhos criados por nós
             (sem pedido). Se o trabalho ainda não tem link, é criado ao copiar ou enviar. */
          const total = (() => { try { return totalsOf(editor.getLines()).gross_cents; } catch { return null; } })();
          const validUntil = addBusinessDays(job.quoted_on || todayISO(), QUOTE_VALID_DAYS);
          const prepareLink = async () => {
            await flushLines();
            const g = grossNow();
            if (!g || g <= 0) { await inform("Orçamento a 0 €", "O orçamento está a 0 €: não é possível enviá-lo ao cliente. Acrescente as linhas com os preços.", { error: true }); return null; }
            const t = job.public_token || (await run(() => API.ensureToken(job.id))).value;
            if (!t) return null;
            job.public_token = t;
            if (!job.quoted_on || todayISO() > addBusinessDays(job.quoted_on, QUOTE_VALID_DAYS)) {   // validade já passou: o orçamento sai hoje
              if (!(await run(() => API.renewQuote(job.id))).ok) return null;
              job.quoted_on = todayISO(); job.quote_update_requested = false;
            }
            return t;
          };
          rows.push(h("div", { class: "req-line" }, h("div", { class: "grow" }, h("b", {}, "Orçamento por link"),
            h("div", { class: "muted" }, !job.public_token
              ? `Ainda não foi enviado ao cliente. Ao enviar, o cliente recebe um link para ver, aprovar ou recusar o orçamento${job.request_at ? "" : " (mesmo sem ter feito o pedido pelo formulário)"}.`
              : [job.quote_opened_at ? `Aberto pelo cliente a ${fmtDateFull(isoOfTimestamp(job.quote_opened_at))}` : "Ainda não aberto pelo cliente",
                 job.quote_read_seconds ? `leu durante ${fmtDuration(job.quote_read_seconds)}` : null,
                 todayISO() > validUntil ? "validade expirada — ao reenviar, renova para hoje" : null].filter(Boolean).join(" · "))),
            btn("Copiar link", async () => {
              const t = await prepareLink(); if (!t) return;
              try { await navigator.clipboard.writeText(publicUrl("orcamento", t)); toast("Link copiado."); } catch { await inform("Link", publicUrl("orcamento", t)); }
              renderReq();
            }),
            btn("Enviar orçamento…", async () => {
              const t = await prepareLink(); if (!t) return;
              renderReq();
              if (!client.email && !client.phone) toast("Este cliente não tem email nem telefone: use «Copiar» e envie por outro meio.");
              sendDialog({ title: "Enviar orçamento ao cliente", text: quoteMessage({ ...job, client_name: job.client_name || client.name }, publicUrl("orcamento", t), total ?? 0),
                subject: `Orçamento #${job.reference} — whiteprints`, email: client.email, phone: client.phone });
            }, "primary")));
          if (job.quote_update_requested) rows.push(h("div", { class: "grow warn" }, h("b", {}, "O cliente pediu a atualização do orçamento."), h("div", { class: "muted" }, "Reveja os preços e renove a validade.")),
            btn("Renovar validade (hoje)", async () => { if ((await run(() => API.renewQuote(job.id))).ok) { toast("Validade renovada."); await reload(); } }));
        } else if (job.public_token && job.quote_answer) {
          rows.push(h("div", { class: "grow" }, h("b", {}, job.quote_answer === "aprovado" ? "O cliente aprovou o orçamento" : "O cliente recusou o orçamento"),
            job.client_due_proposal && job.client_due_proposal !== job.due_date ? h("div", {}, `Prazo preferido pelo cliente: ${fmtDateFull(job.client_due_proposal)}`) : null),
            job.client_due_proposal && job.client_due_proposal !== job.due_date ? btn("Usar este prazo", () => { F.due.value = job.client_due_proposal; toast("Prazo preenchido: clique em Guardar."); }) : null);
        }
        if (rows.length) { reqBar.hidden = false; rows.forEach((x) => reqBar.append(h("div", { class: "req-row" }, x))); }
      }
      async function renderDelivery() {
        clear(delBar); delBar.hidden = true;
        if (!job || !["Completo", "Entregue"].includes(job.status)) return;
        const r = await run(() => API.jobDeliveries(job.id)); if (!r.ok) return;
        const list = r.value, rows = [];
        const when = (d) => `${fmtDateFull(d.day)} · ${d.period === "manha" ? "manhã (9h–13h)" : "tarde (14h–18h)"}`;
        const redo = async (fn, msg) => { if ((await run(fn)).ok) { if (msg) toast(msg); await renderDelivery(); await reloadEventsSilently(); } };
        list.forEach((d) => {
          if (d.status === "pending") rows.push(h("div", { class: "del-row" }, h("div", { class: "grow" }, h("b", {}, d.replaces ? "O cliente pede para reagendar a entrega" : "Entrega pedida pelo cliente"),
              h("div", {}, when(d)), h("div", { class: "muted" }, `Esse período tem ${d.used}/2${d.contact_requested ? " · o cliente pediu para ser contactado" : ""}`)),
            btn("Aprovar", () => redo(() => API.deliveryDecide(d.id, "aprovar"), "Entrega aprovada. O cliente foi avisado."), "primary"),
            btn("Propor outra data", async () => { if (await proposeDeliveryDialog(job)) await renderDelivery(); }),
            btn("Recusar", () => redo(() => API.deliveryDecide(d.id, "recusar"), "Recusada. O cliente foi avisado."))));
          else if (d.status === "proposed") rows.push(h("div", { class: "del-row" }, h("div", { class: "grow" }, h("b", {}, "Proposta enviada ao cliente"), h("div", {}, when(d)),
              h("div", { class: "muted" }, d.contact_requested ? "O cliente pediu para ser contactado." : "À espera da resposta do cliente.")),
            btn("Propor outra", async () => { if (await proposeDeliveryDialog(job)) await renderDelivery(); })));
          else if (d.status === "confirmed") rows.push(h("div", { class: "del-row" }, h("div", { class: "grow" }, h("b", {}, "Entrega confirmada"), h("div", {}, when(d))),
            btn("Cancelar entrega", async () => { if (await confirmDialog("Cancelar entrega", "O cliente recebe um email a avisar e a pedir nova data.", { yes: "Cancelar entrega", no: "Voltar", danger: true })) await redo(() => API.deliveryCancel(job.id), "Entrega cancelada. O cliente foi avisado."); })));
        });
        if (!list.length && job.status === "Completo") rows.push(h("div", { class: "del-row" }, h("div", { class: "grow" }, h("b", {}, "Sem entrega marcada"),
            h("div", { class: "muted" }, job.ready_notified_at ? "O aviso «pronto» já foi enviado ao cliente." : "O cliente ainda não foi avisado de que está pronto."),
            job.client_auto_emails === false ? h("div", { class: "warn-note" }, "Este cliente não recebe emails automáticos. Estes botões enviam na mesma, se quiser.") : null),
          btn("Propor data…", async () => { if (await proposeDeliveryDialog(job)) await renderDelivery(); }, "primary"),
          btn(job.ready_notified_at ? "Reenviar aviso" : "Enviar aviso «pronto»", async () => { if ((await run(() => API.resendReady(job.id))).ok) { toast("Aviso enviado ao cliente."); } })));
        rows.forEach((x) => delBar.append(x)); delBar.hidden = !rows.length;
      }
      const reloadEventsSilently = async () => { try { refresh(); } catch { /* ignora */ } };
      async function reload() {
        const r = await run(() => API.job(job.id));
        if (r.ok) { job = r.value; renderHead(); renderTabs(); }
      }
      async function setHold(on) {
        if (on && !(await confirmDialog("Pôr em stand-by", "O trabalho fica guardado, mas sai das listas e dos números do Hoje até o retomares.", { yes: "Pôr em stand-by", no: "Cancelar" }))) return;
        if ((await run(() => API.setHold(job.id, on))).ok) { toast(on ? "Trabalho em stand-by." : "Trabalho retomado."); await reload(); }
      }
      async function setStatus(target) { if ((await run(() => API.setJobStatus(job.id, target))).ok) { await reload(); return true; } return false; }
      async function move(target) {
        if (target === "Entregue" && !(await confirmDialog("Marcar como entregue", "Confirma que o trabalho já foi entregue ao cliente?", { yes: "Entregue" }))) return;
        if (!(await setStatus(target))) return;
        if (target === "Completo" && job.due_date && job.due_date <= addDaysISO(todayISO(), 1)) {
          toast("O prazo é muito próximo: escolha a data de entrega para propor ao cliente.");
          await proposeDeliveryDialog(job); await renderDelivery();
        }
      }
      async function cancelJob() {
        if (await confirmDialog("Cancelar trabalho", "O trabalho fica «Cancelado» (guardado, mas fora das listas em curso e dos números do Hoje). Podes reabri-lo mais tarde.", { yes: "Cancelar trabalho", no: "Voltar", danger: true }))
          await setStatus("Cancelado");
      }

      function tasksView() {
        const tasks = job.tasks || [];
        const rows = tasks.map((t) => ({
          onClick: async () => { if (await editTask(t)) reload(); },
          cells: [{ t: t.title, b: true, c: t.status === "feito" ? "muted" : "" }, priorityCell(t.priority),
            t.status !== "feito" ? dueCell(t.due_date) : "—", pill(t.status),
            { node: btn(t.status === "feito" ? "Reabrir" : "Concluir", async () => {
              if ((await run(() => (t.status === "feito" ? API.reopenTask(t.id) : API.completeTask(t.id)))).ok) reload();
            }) }],
        }));
        return h("div", {}, h("div", { class: "toolbar" }, btn("+ Nova tarefa", async () => { if (await editTask(null, { job_id: job.id })) reload(); }, "primary")),
          table(["Tarefa", "Prioridade", "Prazo", "Estado", ""], rows, { empty: "Sem tarefas neste trabalho." }));
      }
      function renderTabs() {
        clear(tabsBar); clear(tabBody);
        const open = job ? (job.tasks || []).filter((t) => t.status !== "feito").length : 0;
        const evs = job ? (job.events || []).length : 0;
        const defs = job ? [["notas", "Notas"], ["ficheiros", "Ficheiros"], ["tarefas", open ? `Tarefas · ${open}` : "Tarefas"], ...(evs ? [["agenda", `Agenda · ${evs}`]] : [])] : [["notas", "Notas"], ["ficheiros", "Ficheiros"], ["tarefas", "Tarefas"]];
        defs.forEach(([k, t]) => tabsBar.append(h("button", { type: "button", class: "tab" + (tab === k ? " on" : ""), 
          onclick: () => { if (!job && k !== "notas") { save(k); return; } tab = k; renderTabs(); } }, t)));
        if (tab === "notas") tabBody.append(F.notes);
        else if (tab === "agenda") tabBody.append(h("div", {}, h("div", { class: "toolbar" }, btn("+ Novo evento", async () => { if (await editEvent(null, { job_id: job.id, client_id: job.client_id })) reload(); }, "primary")), eventsTable(job.events || [], reload)));
        else if (tab === "ficheiros") { filesP = filesPanel({ client: { id: job.client_id, name: job.client_name }, jobId: job.id }); tabBody.append(filesP.el); }
        else tabBody.append(tasksView());
        if (!job) tabBody.append(h("p", { class: "muted", style: { marginTop: "10px" } }, "Ao abrir Ficheiros ou Tarefas, o trabalho é guardado e fica logo pronto para receber ficheiros."));
      }

      async function save(nextTab) {
        err.hidden = true;
        if (!F.client.value) return problem("Crie primeiro um cliente (ecrã Clientes).");
        let items;
        try { items = editor.getLines(); } catch (e) { return problem(e.message); }
        let paidAmount = 0;
        if (F.pay.value === "parcial") {
          try { paidAmount = parseEur(F.paidAmt.value); } catch { return problem("Valor já pago inválido."); }
          if (paidAmount <= 0) return problem("Indique o valor já pago (maior que zero) ou escolha «Por pagar».");
          const g = grossNow();
          if (g != null && paidAmount >= g && g > 0) return problem("O valor já pago cobre o total do trabalho: escolha «Pago».");
        }
        const data = {
          due_date: F.due.value || null,
          owner_id: F.owner.value ? Number(F.owner.value) : null,
          paid: F.pay.value === "pago", paid_amount_cents: paidAmount, notes: F.notes.value.trim() || null,
        };
        if (job) data.id = job.id; else data.client_id = Number(F.client.value);
        const saved = await run(() => API.saveJob(data, items));
        if (!saved.ok) return;
        toast("Trabalho guardado com sucesso.");
        if (!job) { if (typeof nextTab === "string") reopenTab = nextTab; close(saved.value); }        // trabalho novo: reabre já guardado, para continuar a trabalhar nele
        else await reload();                 // trabalho existente: a janela fica aberta
      }

      async function doRepeat() { const id = await repeatJobDialog(job); if (id) { openNext = id; closeJob(id); } }
      async function doPrint() {
        const items = (() => { try { return editor.getLines(); } catch (e) { problem(e.message); return null; } })();
        if (!items) return;
        if (!items.length) return problem("Acrescente pelo menos uma linha para imprimir o orçamento.");
        await printQuote({ ...job, items });
      }
      async function doDelete() {
        const msg = `Apagar o trabalho ${orderNo(job.reference)} (${job.client_name})? Apaga também os itens e as tarefas do trabalho. Os ficheiros ficam na ficha do cliente.`;
        if (await confirmDialog("Apagar trabalho", msg, { yes: "Apagar", danger: true }) && (await run(() => API.deleteJob(job.id))).ok) closeJob(null);
      }
      const grid = h("div", { class: "job-grid" },
        h("div", { class: "form-grid" },
          h("label", { class: "field" }, h("span", { class: "lab" }, "Cliente *"), F.client),
          h("label", { class: "field" }, h("span", { class: "lab" }, "Prazo de entrega"), F.due),
          ),
        h("div", { class: "form-grid" },
          h("label", { class: "field" }, h("span", { class: "lab" }, "Pagamento"), F.pay, F.paidAmt, payNote)));
      /* Fatura: bloco à parte (não aparece na lista de ficheiros). */
      const invBar = h("div", { class: "inv-bar" });
      const invPicker = h("input", { type: "file", hidden: true });
      let invRows = [];
      async function loadInv() {
        if (!job) return;
        const r = await run(() => API.files(null, job.id)); if (!r.ok) return;
        invRows = r.value.filter((f) => f.kind === "fatura"); drawInv();
      }
      function drawInv() {
        clear(invBar);
        if (!job) return;
        invBar.append(h("span", { class: "lab" }, "Fatura"));
        invRows.forEach((f) => invBar.append(h("span", { class: "inv-item" },
          h("button", { type: "button", class: "inv-name", onclick: () => run(() => openStored(f.storage_path, f.name, false)) }, f.name),
          btn("Remover", async () => {
            if (!(await confirmDialog("Remover fatura", `Remover «${f.name}»?`, { yes: "Remover", danger: true }))) return;
            if ((await run(() => removeStoredFile(f))).ok) loadInv();
          }, "flat"))));
        invBar.append(btn(invRows.length ? "+ Outra fatura" : "+ Anexar fatura", () => invPicker.click(), invRows.length ? "flat" : null),
          invRows.length ? null : h("span", { class: "muted" }, "Fica à parte dos outros ficheiros."), invPicker);
      }
      invPicker.addEventListener("change", async () => {
        const file = invPicker.files[0]; invPicker.value = ""; if (!file) return;
        const r = await run(async () => {
          toast("A enviar…");
          await uploadFiles([file], { client: { id: job.client_id, name: job.client_name }, jobs: [job], jobId: job.id, kind: "fatura", approved: false, existing: invRows });
        });
        if (r.ok) toast("Fatura anexada.");
        await loadInv();
      });
      drawInv(); loadInv();
      renderHead(); renderTabs();
      return h("div", { class: "modal-body" }, head, stepsBar, origin, holdBar, banner, reqBar, delBar, grid, editor.el, invBar,
        tabsBar, tabBody, err,
        h("div", { class: "modal-foot" }, h("div", { class: "spacer" }), btn("Fechar", () => close(openNext)), btn("Guardar", () => save(), "primary")));
    },
  }).then((r) => (typeof r === "number" ? r : null));
}

/* ---------- impressão / PDF do orçamento (o browser guarda como PDF) ---------- */
async function printQuote(job) {
  const lines = job.items || [];
  const t = totalsOf(lines);
  const c = COMPANY;
  const area = document.getElementById("print-area") || h("div", { id: "print-area" });
  if (!area.parentNode) document.body.append(area);
  clear(area);
  const logo = h("img", { src: "assets/logo.svg", alt: "whiteprints", class: "pq-logo" });
  const issued = job.quoted_on || todayISO(), validUntil = addBusinessDays(issued, QUOTE_VALID_DAYS);
  const clientLines = [job.client_name, job.client_address, job.client_email, job.client_phone, job.client_tax_id ? `NIF ${job.client_tax_id}` : null].filter(Boolean);
  area.append(
    h("div", { class: "pq-head" }, logo, h("div", { class: "pq-meta" }, h("div", { class: "pq-title" }, "Orçamento"), h("b", {}, orderNo(job.reference)),
      h("div", {}, `Emitido em ${fmtDateFull(issued)}`), h("div", {}, `Válido até ${fmtDateFull(validUntil)} (${QUOTE_VALID_DAYS} dias úteis)`))),
    h("div", { class: "pq-parties" },
      h("div", {}, h("div", { class: "pq-lab" }, "De"), h("b", {}, c.name), h("div", {}, c.tagline), h("div", {}, c.place), h("div", {}, c.email), h("div", {}, c.phone), h("div", {}, c.web)),
      h("div", {}, h("div", { class: "pq-lab" }, "Para"), clientLines.map((l, i) => h("div", i === 0 ? { class: "b" } : {}, l)))),
    h("table", { class: "pq-lines" },
      h("thead", {}, h("tr", {}, h("th", {}, "Descrição"), h("th", { class: "r" }, "Qtd"), h("th", { class: "r" }, "Preço unit."), h("th", { class: "r" }, "IVA"), h("th", { class: "r" }, "Total s/ IVA"))),
      h("tbody", {}, lines.map((l) => h("tr", {}, h("td", {}, l.description, l.specs ? h("div", { class: "pq-specs" }, l.specs) : null),
        h("td", { class: "r" }, numText(l.quantity)), h("td", { class: "r" }, eur(l.unit_price_cents)), h("td", { class: "r" }, `${numText(l.vat_rate)}%`),
        h("td", { class: "r" }, eur(lineNet(Number(l.quantity), l.unit_price_cents))))))),
    h("table", { class: "pq-totals" },
      h("tr", {}, h("td", {}, "Total sem IVA"), h("td", { class: "r" }, eur(t.net_cents))),
      h("tr", {}, h("td", {}, "IVA"), h("td", { class: "r" }, eur(t.vat_cents))),
      h("tr", { class: "grand" }, h("td", {}, "Total"), h("td", { class: "r" }, eur(t.gross_cents)))),
    job.due_date ? h("div", { class: "pq-notes" }, h("b", {}, "Prazo de entrega pretendido"), h("div", {}, fmtDateFull(job.due_date))) : null,
    h("div", { class: "pq-foot" }, `${c.name} · ${c.place} · ${c.email} · ${c.phone} · ${c.web}`));
  try { await logo.decode(); } catch { /* sem logótipo, imprime na mesma */ }
  await new Promise((r) => setTimeout(r, 250));   // deixa o browser pintar o logótipo antes de abrir a impressão
  const old = document.title;
  document.title = `Orçamento ${job.reference} - ${slug(job.client_name)}`;
  const done = () => { document.title = old; window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  window.print();
}
