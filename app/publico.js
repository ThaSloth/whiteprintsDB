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
  clear(app).append(h("div", { class: "top" }, h("img", { src: "assets/logo.svg", alt: "whiteprints" }), h("span", {}, tag || "")), h("main", {}, kids));
  document.title = title;
}
const pubMsg = (title, text) => pubShell("whiteprints", "", h("div", { class: "done" }, h("h1", {}, title), h("p", { class: "lead" }, text)));

async function pubStart(page) {
  const c = window.WP_CONFIG || {};
  if (!c.SUPABASE_URL || !window.supabase) return pubMsg("Indisponível", "Esta página não está disponível neste momento.");
  sb = window.supabase.createClient(c.SUPABASE_URL.trim(), c.SUPABASE_ANON_KEY.trim(), { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const t = pubToken();
  if (t.length < 32) return pubMsg("Link inválido", "Este link não está completo. Peça-nos um novo, por favor.");
  try { if (page === "pedido") await pedidoPage(t); else await orcamentoPage(t); }
  catch (e) { pubMsg("Ocorreu um erro", friendly(e)); }
}

/* ---------- pedido ---------- */
async function pedidoPage(t) {
  const info = await rpc("wp_public_request", { p_token: t });
  if (info.state === "invalid") return pubMsg("Link inválido", "Este link não existe ou foi cancelado. Fale connosco, por favor.");
  if (info.state === "submitted") return pubMsg("Já recebemos o seu pedido", `Obrigado! O pedido #${info.reference} está connosco e respondemos em breve com um orçamento.`);
  if (info.state === "closed") return pubMsg("Pedido já tratado", `O pedido #${info.reference} já está em andamento. Se precisar de alguma coisa, fale connosco.`);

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
      subsHost.append(h("div", { class: "sub" }, h("h3", {}, c.label), kids.length ? h("div", { class: "g" }, kids) : h("p", {}, "Conte-nos mais nos detalhes, mais abaixo.")));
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
  const details = h("textarea", { placeholder: "Texto, cores, onde vai ser usado…" });
  const due = input("date");
  const artChips = h("div", { class: "chips" }), upBox = h("div");
  const picker = h("input", { type: "file", multiple: true, hidden: true });
  const drawFiles = () => {
    clear(fileList);
    files.forEach((f, i) => fileList.append(h("div", {}, `📎 ${f.name} · ${(f.size / 1048576).toFixed(1).replace(".", ",")} MB`, h("button", { type: "button", onclick: () => { files.splice(i, 1); drawFiles(); } }, "remover"))));
  };
  picker.addEventListener("change", () => {
    for (const f of picker.files) { if (files.length >= 5) break; if (f.size > 25 * 1048576) { showErr(`«${f.name}» tem mais de 25 MB. Envie-nos esse ficheiro por email, por favor.`); continue; } files.push(f); }
    picker.value = ""; drawFiles();
  });
  const drawArt = () => {
    clear(artChips).append([["tenho", "Já tenho a arte final"], ["design", "Preciso de design"]].map(([k, l]) =>
      h("button", { type: "button", class: "chip" + (art === k ? " on" : ""), onclick: () => { art = k; drawArt(); } }, l)));
    clear(upBox);
    if (art === "tenho") upBox.append(h("label", { class: "up" }, "📎 Juntar ficheiros (PDF, imagem…)", picker), fileList);
    else upBox.append(h("p", { class: "h", style: { margin: "10px 0 0" } }, "Perfeito: tratamos nós do design. Se tiver logótipo ou imagens, pode juntar aqui."), h("label", { class: "up" }, "📎 Juntar ficheiros (opcional)", picker), fileList);
  };
  const name = input("text"), email = input("email", "", { inputMode: "email", autocomplete: "email" }), phone = input("tel", "", { autocomplete: "tel" });
  const wa = h("input", { type: "checkbox" });
  const err = h("div", { class: "err", hidden: true }), go = h("button", { type: "button", class: "go" }, "Enviar pedido");
  function showErr(m) { err.textContent = m; err.hidden = false; err.scrollIntoView({ block: "nearest" }); }
  go.addEventListener("click", async () => {
    err.hidden = true;
    if (!chosen.size) return showErr("Escolha pelo menos uma opção em «O que precisa?».");
    if (!email.value.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.value.trim())) return showErr("Indique um email válido.");
    const ph = fmtPhone(phone.value);
    if (!ph) return showErr("Indique um telemóvel válido (por exemplo 912 345 678).");
    for (const c of PUB_CATS.filter((x) => chosen.has(x.key))) {
      const v = chosen.get(c.key).qty.value.trim().replace(",", ".");
      if (c.fields.includes("qty") && !/^[0-9]{1,7}([.][0-9]+)?$/.test(v) ) return showErr(`Indique a quantidade de «${c.label}» em números (por exemplo 250).`);
    }
    go.disabled = true; go.textContent = "A enviar…";
    try {
      const up = [];
      for (const f of files) {
        const path = `pedidos/${t}/${Date.now()}-${up.length}-${slug(f.name)}`;
        const r = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type || "application/octet-stream", upsert: false });
        if (r.error) throw new Error(`Não foi possível enviar «${f.name}». Tente outra vez ou envie-nos por email.`);
        up.push({ path, name: f.name });
      }
      const cats = PUB_CATS.filter((c) => chosen.has(c.key)).map((c) => {
        const s = chosen.get(c.key);
        return { key: c.key, label: c.label, qty: s.qty.value.trim().replace(",", "."), size: s.size.value.trim(), format: s.format.value };
      });
      const res = await rpc("wp_public_submit", { p_token: t, p_data: { name: name.value.trim(), email: email.value.trim(), phone: ph, whatsapp: wa.checked, cats,
        details: details.value.trim(), due_date: due.value || null, art, files: up } });
      pubShell("Pedido enviado", "", h("div", { class: "done" }, h("h1", {}, "Pedido recebido!"), h("p", { class: "lead" }, `Obrigado! O seu pedido #${res.reference} está connosco. Respondemos em breve com um orçamento.`)));
    } catch (e) { showErr(friendly(e)); go.disabled = false; go.textContent = "Enviar pedido"; }
  });
  drawChips(); drawArt();
  pubShell("Pedido #" + info.reference, `Pedido #${info.reference}`,
    h("h1", {}, "Diga-nos o que precisa"), h("p", { class: "lead" }, "Respondemos com um orçamento. Leva cerca de 2 minutos."),
    h("div", { class: "sec" }, h("h2", {}, "O que precisa?"), h("p", { class: "h" }, "Pode escolher várias coisas."), chipsHost, subsHost),
    h("div", { class: "sec" }, h("h2", {}, "Detalhes do pedido"), h("p", { class: "h" }, "Tudo o que nos ajude a perceber: texto, cores, onde vai ser usado…"), details,
      h("div", { class: "g", style: { marginTop: "12px" } }, field("Para quando precisa?", due, "full"))),
    h("div", { class: "sec" }, h("h2", {}, "Arte final"), artChips, upBox),
    h("div", { class: "sec" }, h("h2", {}, "Os seus contactos"), h("div", { class: "g", style: { marginTop: "10px" } },
      field("Nome", name, "full"), field("Email *", email), field("Telemóvel *", phone)),
      h("label", { class: "chk" }, wa, "Tenho WhatsApp neste número")),
    err, go, h("p", { class: "note" }, "Este link só pode ser usado uma vez."));
}

/* ---------- orçamento ---------- */
async function orcamentoPage(t) {
  const q = await rpc("wp_public_quote", { p_token: t });
  if (q.state === "invalid") return pubMsg("Link inválido", "Este link não existe ou foi cancelado. Fale connosco, por favor.");
  if (q.state === "pending") return pubMsg("Orçamento em preparação", "Ainda estamos a preparar o seu orçamento. Assim que estiver pronto, avisamos.");
  if (q.state === "approved") return pubMsg("Orçamento aprovado", `Obrigado! O orçamento #${q.reference} está aprovado e já estamos a tratar do seu trabalho.`);
  if (q.state === "declined") return pubMsg("Orçamento recusado", `O orçamento #${q.reference} foi recusado. Se mudar de ideias, fale connosco.`);
  const tt = totalsOf(q.lines);
  const err = h("div", { class: "err", hidden: true });
  const showErr = (m) => { err.textContent = m; err.hidden = false; };
  const due = h("input", { type: "date", value: q.due_date || "" });
  const send = async (action, ok) => {
    err.hidden = true;
    try { await rpc("wp_public_answer", { p_token: t, p_action: action, p_due: action === "aprovar" && due.value ? due.value : null }); ok(); }
    catch (e) { showErr(friendly(e)); }
  };
  const expired = q.expired;
  const actions = expired
    ? h("div", {}, h("div", { class: "warn" }, `Este orçamento expirou a ${fmtDateFull(q.valid_until)}.`),
        q.update_requested ? h("p", { class: "lead", style: { marginTop: "12px" } }, "Já pedimos a atualização. Entramos em contacto em breve.")
          : h("button", { type: "button", class: "go", onclick: () => send("atualizar", () => pubMsg("Pedido enviado", "Vamos atualizar o orçamento e voltamos a falar consigo."))}, "Pedir atualização do orçamento"))
    : h("div", { class: "act" },
        h("button", { type: "button", class: "go ghost", onclick: () => { if (confirm("Recusar este orçamento?")) send("recusar", () => pubMsg("Orçamento recusado", "Obrigado pela resposta. Se mudar de ideias, fale connosco.")); } }, "Recusar"),
        h("button", { type: "button", class: "go", onclick: () => send("aprovar", () => pubMsg("Orçamento aprovado", `Obrigado! O orçamento #${q.reference} está aprovado e já estamos a tratar do seu trabalho.`)) }, "Aprovar orçamento"));
  pubShell("Orçamento #" + q.reference, `Orçamento #${q.reference}`,
    h("h1", {}, `Orçamento #${q.reference}`), h("p", { class: "lead" }, `${q.client_name} · válido até ${fmtDateFull(q.valid_until)} (${QUOTE_VALID_DAYS} dias úteis)`),
    h("div", { class: "sec" }, h("table", { class: "q" }, h("tbody", {}, q.lines.map((l) => h("tr", {},
      h("td", {}, l.description, l.specs ? h("div", { class: "specs" }, l.specs) : null, h("div", { class: "specs" }, `${numText(l.quantity)} × ${eur(l.unit_price_cents)}${Number(l.vat_rate) ? ` + IVA ${numText(l.vat_rate)}%` : ""}`)),
      h("td", { class: "r" }, eur(lineNet(Number(l.quantity), l.unit_price_cents))))))),
      Number(tt.vat_cents) ? h("div", { class: "tot" }, h("span", {}, "IVA"), h("b", {}, eur(tt.vat_cents))) : null,
      h("div", { class: "tot big" }, h("span", {}, "Total"), h("b", {}, eur(tt.gross_cents)))),
    expired ? null : h("div", { class: "sec" }, h("h2", {}, "Prazo de entrega"), h("p", { class: "h" }, q.due_date ? `Previsto: ${fmtDateFull(q.due_date)}. Se preferir outra data, escolha-a aqui (confirmamos consigo).` : "Se tiver uma data preferida, escolha-a aqui."), h("label", { class: "f" }, due)),
    actions, err, h("p", { class: "note" }, "whiteprints · Silves · info@whiteprints.pt"));
  // tempo de leitura: conta só enquanto a página está visível
  let secs = 0;
  setInterval(() => { if (document.visibilityState === "visible") secs += 5; }, 5000);
  setInterval(() => { if (secs > 0) rpc("wp_public_ping", { p_token: t, p_seconds: secs }).catch(() => {}); }, 15000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && secs > 0) rpc("wp_public_ping", { p_token: t, p_seconds: secs }).catch(() => {}); });
}
