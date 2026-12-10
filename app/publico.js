"use strict";
/* =============================================================================
   whiteprints · páginas públicas para clientes (sem sessão): pedido.html e orcamento.html
   Só falam com a base de dados através das funções wp_public_* (precisam do token do link).
   ============================================================================= */
const PUB_CATS = [
  { key: "cartoes", label: "Cartões de visita", fields: ["qty"] },
  { key: "flyers", label: "Flyers / folhetos", fields: ["qty", "format:A4,A5,A6,DL,Outro"] },
  { key: "impressoes", label: "Impressões simples", fields: ["qty", "format:A3,A4,A5,A6"] },
  { key: "grande", label: "Impressão grande formato", fields: ["qty", "size"] },
  { key: "vinil", label: "Vinil de recorte", fields: ["qty", "size"] },
  { key: "textil", label: "Têxtil DTF", fields: ["qty", "size"] },
  { key: "design", label: "Design gráfico", fields: [] },
  { key: "foto", label: "Foto / vídeo", fields: [] },
  { key: "redes", label: "Redes sociais", fields: [] },
  { key: "outro", label: "Outro", fields: [] },
];
const pubToken = () => new URLSearchParams(location.search).get("t") || "";
function pubShell(title, tag, ...kids) {
  const app = document.getElementById("app");
  clear(app).append(h("div", { class: "top" }, h("img", { src: "assets/logo-white.svg", alt: "whiteprints" }), h("span", {}, tag || "")), h("main", {}, kids));
  document.title = title;
}
const pubMsg = (title, text) => pubShell("whiteprints", "", h("div", { class: "done" }, h("h1", {}, title), h("p", { class: "lead" }, text)));

async function pubStart(page) {
  const c = window.WP_CONFIG || {};
  if (!c.SUPABASE_URL || !window.supabase) return pubMsg("Indisponível", "Esta página não está disponível neste momento.");
  sb = window.supabase.createClient(c.SUPABASE_URL.trim(), c.SUPABASE_ANON_KEY.trim(), { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const t = pubToken();
  if (t.length < 32) return pubMsg("Link inválido", "Este link não está completo. Peça-nos um novo, por favor.");
  try { if (page === "pedido") await pedidoPage(t); else if (page === "entrega") await entregaPage(t); else await orcamentoPage(t); }
  catch (e) { pubMsg("Ocorreu um erro", tuMsg(friendly(e))); }
}

/* As mensagens gerais da app são formais; para o cliente tratamos por tu. */
const tuMsg = (m) => String(m).replace("Tente outra vez daqui a pouco.", "Tenta outra vez daqui a pouco.").replace("Recarregue a página e volte a entrar.", "Recarrega a página e tenta outra vez.");

/* Janela «tem a certeza?» para decisões que o cliente não pode desfazer. Devolve true/false. */
function confirmPub(title, text, yes = "Sim, confirmar") {
  return new Promise((resolve) => {
    const dlg = h("dialog", { class: "cf" });
    let res = false;
    const done = (v) => { res = v; dlg.close(); };
    dlg.append(h("h2", {}, title), text ? h("p", {}, text) : null,
      h("div", { class: "act" }, h("button", { type: "button", class: "go ghost", onclick: () => done(false) }, "Voltar"), h("button", { type: "button", class: "go", autofocus: true, onclick: () => done(true) }, yes)));
    dlg.addEventListener("close", () => { dlg.remove(); resolve(res); });
    dlg.addEventListener("click", (e) => { if (e.target === dlg) done(false); });
    document.body.append(dlg); dlg.showModal();
  });
}

/* ---------- pedido ---------- */
async function pedidoPage(t) {
  const info = await rpc("wp_public_request", { p_token: t });
  if (info.state === "invalid") return pubMsg("Link inválido", "Este link não existe ou foi cancelado. Fala connosco, por favor.");
  if (info.state === "submitted") return pubMsg("Já recebemos o teu pedido", `Obrigado! O pedido #${info.reference} está connosco e respondemos em breve com um orçamento.`);
  if (info.state === "closed") return pubMsg("Pedido já tratado", `O pedido #${info.reference} já está em andamento. Se precisares de alguma coisa, fala connosco.`);

  const chosen = new Map();             // key → { inputs }
  let art = "tenho", files = [];
  const chipsHost = h("div", { class: "chips" }), subsHost = h("div"), fileList = h("div", { class: "files" });
  const input = (type, ph, extra) => h("input", { type, placeholder: ph || "", autocomplete: "off", ...(extra || {}) });
  const field = (lab, el, cls) => h("label", { class: "f " + (cls || "") }, lab, el);
  const drawSubs = () => {
    clear(subsHost);
    PUB_CATS.filter((c) => chosen.has(c.key)).forEach((c) => {
      const st = chosen.get(c.key), kids = [];
      c.fields.forEach((f) => {
        if (f === "qty") kids.push(field("Quantidade", st.qty));
        else if (f === "size") kids.push(field("Medidas (opcional)", st.size));
        else if (f.startsWith("format")) kids.push(field("Formato", st.format));
      });
      subsHost.append(h("div", { class: "sub" }, h("h3", {}, c.label), kids.length ? h("div", { class: "g" }, kids) : h("p", {}, "Conta-nos mais nos detalhes, mais abaixo.")));
    });
  };
  const drawChips = () => {
    clear(chipsHost);
    PUB_CATS.forEach((c) => chipsHost.append(h("button", { type: "button", class: "chip" + (chosen.has(c.key) ? " on" : ""), "aria-pressed": String(chosen.has(c.key)), onclick: () => {
      if (chosen.has(c.key)) chosen.delete(c.key);
      else {
        const fm = c.fields.find((f) => f.startsWith("format"));
        const opts = fm ? fm.split(":")[1].split(",") : [];
        chosen.set(c.key, { qty: input("text", "", { inputMode: "numeric" }), size: input("text", "ex.: 200 × 100 cm"),
          format: h("select", {}, h("option", { value: "" }, "—"), opts.map((o) => h("option", { value: o }, o))) });
      }
      drawChips(); drawSubs();
    } }, c.label)));
  };
  const details = h("textarea", { rows: 9, placeholder: "Por exemplo: o que precisas, quantidades, medidas, texto, cores, onde vai ser usado, referências…" });
  const due = input("date");
  const artChips = h("div", { class: "chips" }), upBox = h("div");
  const picker = h("input", { type: "file", multiple: true, hidden: true });
  const drawFiles = () => {
    clear(fileList);
    files.forEach((f, i) => fileList.append(h("div", {}, `📎 ${f.name} · ${(f.size / 1048576).toFixed(1).replace(".", ",")} MB`, h("button", { type: "button", onclick: () => { files.splice(i, 1); drawFiles(); } }, "remover"))));
  };
  picker.addEventListener("change", () => {
    for (const f of picker.files) { if (files.length >= 5) break; if (f.size > 25 * 1048576) { showErr(`«${f.name}» tem mais de 25 MB. Envia-nos esse ficheiro por email, por favor.`); continue; } files.push(f); }
    picker.value = ""; drawFiles();
  });
  const drawArt = () => {
    clear(artChips).append([["tenho", "Já tenho a arte final"], ["design", "Preciso de design"]].map(([k, l]) =>
      h("button", { type: "button", class: "chip" + (art === k ? " on" : ""), onclick: () => { art = k; drawArt(); } }, l)));
    clear(upBox);
    if (art === "tenho") upBox.append(h("label", { class: "up" }, "📎 Juntar ficheiros (PDF, imagem…)", picker), fileList);
    else upBox.append(h("p", { class: "h", style: { margin: "10px 0 0" } }, "Perfeito: tratamos nós do design. Se tiveres logótipo ou imagens, podes juntar aqui."), h("label", { class: "up" }, "📎 Juntar ficheiros (opcional)", picker), fileList);
  };
  const email = input("email", "", { inputMode: "email", autocomplete: "email" }), phone = input("tel", "", { autocomplete: "tel" });
  const wa = h("input", { type: "checkbox" });
  const err = h("div", { class: "err", hidden: true }), go = h("button", { type: "button", class: "go" }, "Enviar pedido");
  function showErr(m) { err.textContent = m; err.hidden = false; err.scrollIntoView({ block: "nearest" }); }
  go.addEventListener("click", async () => {
    err.hidden = true;
    if (!details.value.trim() && !files.length) return showErr("Escreve nos detalhes do pedido o que pretendes.");
    if (!info.has_email && (!email.value.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.value.trim()))) return showErr("Indica um email válido.");
    const ph = fmtPhone(phone.value);
    if (!ph) return showErr("Indica um telemóvel válido (por exemplo 912 345 678).");
    for (const c of PUB_CATS.filter((x) => chosen.has(x.key))) {
      const v = chosen.get(c.key).qty.value.trim().replace(",", ".");
      if (c.fields.includes("qty") && !/^[0-9]{1,7}([.][0-9]+)?$/.test(v) ) return showErr(`Indica a quantidade de «${c.label}» em números (por exemplo 250).`);
    }
    go.disabled = true; go.textContent = "A enviar…";
    try {
      const up = [];
      for (const f of files) {
        const path = `pedidos/${t}/${Date.now()}-${up.length}-${slug(f.name)}`;
        const r = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type || "application/octet-stream", upsert: false });
        if (r.error) throw new Error(`Não foi possível enviar «${f.name}». Tenta outra vez ou envia-nos por email.`);
        up.push({ path, name: f.name });
      }
      const cats = PUB_CATS.filter((c) => chosen.has(c.key)).map((c) => {
        const s = chosen.get(c.key);
        return { key: c.key, label: c.label, qty: s.qty.value.trim().replace(",", "."), size: s.size.value.trim(), format: s.format.value };
      });
      const res = await rpc("wp_public_submit", { p_token: t, p_data: { name: "", email: email.value.trim(), phone: ph, whatsapp: wa.checked, cats,
        details: details.value.trim(), due_date: due.value || null, art, files: up } });
      pubShell("Pedido enviado", "", h("div", { class: "done" }, h("h1", {}, "Pedido recebido!"), h("p", { class: "lead" }, `Obrigado! O teu pedido #${res.reference} está connosco. Respondemos em breve com um orçamento.`)));
    } catch (e) { showErr(tuMsg(friendly(e))); go.disabled = false; go.textContent = "Enviar pedido"; }
  });
  drawArt();
  pubShell("Pedido #" + info.reference, `Pedido #${info.reference}`,
    h("h1", {}, "Diz-nos o que precisas"), h("p", { class: "lead" }, "Respondemos com um orçamento. Leva cerca de 2 minutos."),
    h("div", { class: "sec" }, h("h2", {}, "Detalhes do pedido"), h("p", { class: "h" }, "Fala-nos o máximo que conseguires sobre o projeto. Se já tiveres ideia das quantidades, diz-nos logo: assim conseguimos dar-te um orçamento o mais próximo possível, com toda a informação necessária."), details,
      h("div", { class: "g", style: { marginTop: "12px" } }, field("Para quando precisas?", due, "full"))),
    h("div", { class: "sec" }, h("h2", {}, "Arte final"), artChips, upBox),
    h("div", { class: "sec" }, h("h2", {}, "Os teus contactos"), h("div", { class: "g", style: { marginTop: "10px" } },
      info.has_email ? null : field("Email *", email), field("Telemóvel *", phone)),
      h("label", { class: "chk" }, wa, "Tenho WhatsApp neste número")),
    err, go, h("p", { class: "note" }, "Este link só pode ser usado uma vez."));
}

/* ---------- orçamento ---------- */
async function orcamentoPage(t) {
  const q = await rpc("wp_public_quote", { p_token: t });
  if (q.state === "invalid") return pubMsg("Link inválido", "Este link não existe ou foi cancelado. Fala connosco, por favor.");
  if (q.state === "pending") return pubMsg("Orçamento em preparação", "Ainda estamos a preparar o teu orçamento. Assim que estiver pronto, avisamos.");
  if (q.state === "approved") return pubMsg("Orçamento aprovado", `Obrigado! O orçamento #${q.reference} está aprovado e já estamos a tratar do teu trabalho.`);
  if (q.state === "declined") return pubMsg("Orçamento recusado", `O orçamento #${q.reference} foi recusado. Se mudares de ideias, fala connosco.`);
  const tt = totalsOf(q.lines);
  const err = h("div", { class: "err", hidden: true });
  const showErr = (m) => { err.textContent = m; err.hidden = false; };
  const send = async (action, ok) => {
    err.hidden = true;
    try { await rpc("wp_public_answer", { p_token: t, p_action: action, p_due: null }); ok(); }
    catch (e) { showErr(tuMsg(friendly(e))); }
  };
  const expired = q.expired;
  const actions = expired
    ? h("div", {}, h("div", { class: "warn" }, `Este orçamento expirou a ${fmtDateFull(q.valid_until)}.`),
        q.update_requested ? h("p", { class: "lead", style: { marginTop: "12px" } }, "Já pedimos a atualização. Entramos em contacto em breve.")
          : h("button", { type: "button", class: "go", onclick: async () => { if (await confirmPub("Pedir atualização do orçamento?", "Vamos rever os preços e voltamos a falar contigo.", "Sim, pedir")) send("atualizar", () => pubMsg("Pedido enviado", "Vamos atualizar o orçamento e voltamos a falar contigo.")); } }, "Pedir atualização do orçamento"))
    : h("div", { class: "act" },
        h("button", { type: "button", class: "go ghost", onclick: async () => { if (await confirmPub("Recusar este orçamento?", "Não vamos avançar com este trabalho. Se mudares de ideias, fala connosco.", "Sim, recusar")) send("recusar", () => pubMsg("Orçamento recusado", "Obrigado pela resposta. Se mudares de ideias, fala connosco.")); } }, "Recusar"),
        h("button", { type: "button", class: "go", onclick: async () => { if (await confirmPub("Aprovar este orçamento?", `Ao aprovar, damos início ao teu trabalho pelo valor de ${eur(tt.gross_cents)}. Esta decisão não se desfaz aqui.`, "Sim, aprovar")) send("aprovar", () => pubMsg("Orçamento aprovado", `Obrigado! O orçamento #${q.reference} está aprovado e já estamos a tratar do teu trabalho.`)); } }, "Aprovar orçamento"));
  pubShell("Orçamento #" + q.reference, `Orçamento #${q.reference}`,
    h("h1", {}, `Orçamento #${q.reference}`), h("p", { class: "lead" }, `${q.client_name} · válido até ${fmtDateFull(q.valid_until)} (${QUOTE_VALID_DAYS} dias úteis)`),
    h("div", { class: "sec" }, h("table", { class: "q" }, h("tbody", {}, q.lines.map((l) => h("tr", {},
      h("td", {}, l.description, l.specs ? h("div", { class: "specs" }, l.specs) : null, h("div", { class: "specs" }, `${numText(l.quantity)} × ${eur(l.unit_price_cents)}${Number(l.vat_rate) ? ` + IVA ${numText(l.vat_rate)}%` : ""}`)),
      h("td", { class: "r" }, eur(lineNet(Number(l.quantity), l.unit_price_cents))))))),
      Number(tt.vat_cents) ? h("div", { class: "tot" }, h("span", {}, "IVA"), h("b", {}, eur(tt.vat_cents))) : null,
      h("div", { class: "tot big" }, h("span", {}, "Total"), h("b", {}, eur(tt.gross_cents)))),
    // a data pretendida já foi indicada no pedido: aqui só se mostra o prazo previsto (sem pedir outra vez)
    expired || !q.due_date ? null : h("p", { class: "lead", style: { margin: "0 0 14px" } }, `Entrega prevista: ${fmtDateFull(q.due_date)}.`),
    actions, err, h("p", { class: "note" }, "whiteprints · Silves · info@whiteprints.pt"));
  // tempo de leitura: conta só enquanto a página está visível
  let secs = 0;
  setInterval(() => { if (document.visibilityState === "visible") secs += 5; }, 5000);
  setInterval(() => { if (secs > 0) rpc("wp_public_ping", { p_token: t, p_seconds: secs }).catch(() => {}); }, 15000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && secs > 0) rpc("wp_public_ping", { p_token: t, p_seconds: secs }).catch(() => {}); });
}


/* ---------- entrega ---------- */
const PERIODS = { manha: "Manhã · 9h–13h", tarde: "Tarde · 14h–18h" };
const periodText = (p) => (p === "manha" ? "de manhã (9h–13h)" : "à tarde (14h–18h)");
const dayText = (iso) => { const d = new Date(iso + "T12:00:00"); const w = d.toLocaleDateString("pt-PT", { weekday: "long" }); return `${w.charAt(0).toUpperCase() + w.slice(1)}, ${d.getDate()} ${d.toLocaleDateString("pt-PT", { month: "short" }).replace(".", "")}`; };
async function entregaPage(t, picking = false) {
  const q = await rpc("wp_public_delivery", { p_token: t });
  if (q.state === "invalid") return pubMsg("Link inválido", "Este link não existe ou já não está ativo. Fala connosco, por favor.");
  if (q.state === "not_ready") return pubMsg(`Pedido #${q.reference}`, "Ainda estamos a trabalhar no teu pedido. Avisamos por email assim que estiver pronto, para combinar a entrega.");
  if (q.state === "done") return pubMsg("Pedido entregue", `O pedido #${q.reference} já foi entregue. Obrigado!`);
  const err = h("div", { class: "err", hidden: true });
  const showErr = (m) => { err.textContent = m; err.hidden = false; err.scrollIntoView({ block: "nearest" }); };
  const answer = async (action, doneText) => {
    err.hidden = true;
    try { await rpc("wp_public_delivery_answer", { p_token: t, p_action: action }); if (doneText) { pubMsg("Obrigado", doneText); } else await entregaPage(t); }
    catch (e) { showErr(tuMsg(friendly(e))); }
  };
  const box = (tag, line, extra) => h("div", { class: "sec" }, h("span", { class: "pill" }, tag), h("h2", { style: { marginTop: "10px" } }, line), extra || null);
  const parts = [h("h1", {}, `O teu pedido #${q.reference} está pronto`)];
  const cur = q.current, prop = q.proposal, pend = q.pending;
  // O cliente só vê a entrega confirmada (sem botões): cancelar/reagendar faz-se falando connosco.
  if (cur && !prop && !pend) parts.push(box("Entrega confirmada", `${dayText(cur.day)} · ${periodText(cur.period)}`, h("p", { class: "h", style: { marginTop: "8px" } }, "Para alterar a data, fala connosco, por favor.")));
  // Havendo uma data nova em jogo, a anterior já não vale: só se refere como «data anterior», nunca como confirmada.
  const prevLine = cur ? h("p", { class: "h", style: { marginTop: "8px" } }, `Data anterior (a substituir): ${dayText(cur.day)} · ${periodText(cur.period)}`) : null;
  if (pend) parts.push(box("A aguardar confirmação", `${dayText(pend.day)} · ${periodText(pend.period)}`, h("div", {}, prevLine, h("p", { class: "h", style: { marginTop: "8px" } }, "Recebemos o teu pedido e confirmamos por email assim que possível."))));
  if (prop && !pend && !picking) {
    parts.push(box("Propomos", `${dayText(prop.day)} · ${periodText(prop.period)}`, h("div", {}, prevLine,
      h("button", { type: "button", class: "go", onclick: async () => { if (await confirmPub("Confirmar esta data?", `${dayText(prop.day)} · ${periodText(prop.period)}. Depois de confirmada, só se altera falando connosco.`, "Sim, confirmar")) answer("confirmar"); } }, "Confirmar esta data"),
      h("button", { type: "button", class: "go ghost", onclick: () => entregaPage(t, true) }, "Proponho outra data"),
      h("button", { type: "button", class: "go ghost", onclick: async () => { if (await confirmPub("Preferes ser contactado?", "Deixamos esta proposta de lado e entramos em contacto contigo para combinar a entrega.", "Sim, contactem-me")) answer("contactar", "Perfeito, entramos em contacto contigo em breve."); } }, "Prefiro ser contactado"))));
  }
  const showPicker = picking || (!cur && !pend && !prop);
  if (showPicker) {
    let sel = null, shown = 8;
    const go = h("button", { type: "button", class: "go", disabled: true }, "Escolhe um período");
    const host = h("div", {});
    const draw = () => {
      clear(host);
      q.slots.slice(0, shown).forEach((d) => host.append(h("div", { class: "day" }, h("b", {}, dayText(d.day)), h("div", { class: "sl" },
        ["manha", "tarde"].map((p) => h("button", { type: "button", class: "slot" + (sel && sel.day === d.day && sel.period === p ? " on" : ""), disabled: !d[p],
          onclick: () => { sel = { day: d.day, period: p }; go.disabled = false; go.textContent = `Pedir entrega · ${dayText(d.day)}, ${p === "manha" ? "manhã" : "tarde"}`; draw(); } }, PERIODS[p]))))));
      if (shown < q.slots.length) host.append(h("button", { type: "button", class: "more", onclick: () => { shown += 8; draw(); } }, "Ver mais dias ▾"));
    };
    go.addEventListener("click", async () => {
      if (!sel) return; err.hidden = true;
      if (!(await confirmPub("Pedir esta entrega?", `${dayText(sel.day)} · ${periodText(sel.period)}. Confirmamos contigo por email assim que possível.`, "Sim, pedir entrega"))) return;
      go.disabled = true;
      try { await rpc("wp_public_delivery_book", { p_token: t, p_day: sel.day, p_period: sel.period }); await entregaPage(t); }
      catch (e) { showErr(tuMsg(friendly(e))); go.disabled = false; }
    });
    draw();
    parts.push(h("div", { class: "sec" }, h("h2", {}, picking ? "Escolhe outra data" : "Quando queres receber?"),
      h("p", { class: "h" }, "Entregamos em mão, em dias úteis. Os períodos riscados já não estão disponíveis."), host), go);
    if (picking) parts.push(h("button", { type: "button", class: "go ghost", onclick: () => entregaPage(t) }, "Voltar"));
  }
  parts.push(err, h("p", { class: "note" }, "whiteprints · Silves · info@whiteprints.pt"));
  pubShell("Entrega #" + q.reference, `Pedido #${q.reference}`, ...parts);
}
