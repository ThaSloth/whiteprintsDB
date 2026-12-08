// Função de email da whiteprints (Supabase Edge Function) — envia através do Resend.
// Três modos:
//  0) "system_client": chamada pela base de dados (x-wp-secret) → avisos automáticos ao cliente (produção, pronto, entrega…).
//  1) "client": chamada pela app com a sessão do André/Marina → envia ao cliente (com resposta para info@).
//  2) "internal": chamada pela base de dados (x-wp-secret) → aviso para info@whiteprints.pt.
// Segredos necessários (Supabase → Edge Functions → Secrets): RESEND_API_KEY, WP_SECRET.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const FROM = "whiteprints <encomendas@whiteprints.pt>";
const INTERNAL_TO = "info@whiteprints.pt";
const REPLY_TO = "info@whiteprints.pt";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-wp-secret", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function layout(innerHtml: string, footer: string) {
  return `<div style="background:#f4f2ec;padding:24px 12px;font-family:-apple-system,Helvetica,Arial,sans-serif">
  <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;border:1px solid #e3e0d6;overflow:hidden">
    <div style="padding:22px 26px;font-size:15px;line-height:1.55;color:#1d1d1b"><div style="font-weight:700;letter-spacing:.5px;margin-bottom:16px">whiteprints</div>${innerHtml}</div>
    <div style="padding:14px 26px;border-top:1px solid #eee;font-size:12px;color:#888">${footer}</div></div></div>`;
}
// Texto simples → HTML: parágrafos, e cada link vira botão.
function textToHtml(text: string) {
  return esc(text).split(/\n{2,}/).map((p) => "<p style=\"margin:0 0 14px\">" + p.replace(/\n/g, "<br>").replace(/(https?:\/\/[^\s<]+)/g, (u) =>
    `</p><p style="margin:0 0 14px"><a href="${u}" style="display:inline-block;background:#1d1d1b;color:#fff;padding:11px 20px;border-radius:8px;text-decoration:none">${/entrega\.html/.test(u) ? "Escolher / ver entrega" : /orcamento\.html/.test(u) ? "Ver orçamento" : /pedido\.html/.test(u) ? "Preencher pedido" : "Abrir"}</a></p><p style="margin:0 0 14px">`) + "</p>").join("").replace(/<p style="margin:0 0 14px"><\/p>/g, "");
}
async function resend(payload: Record<string, unknown>) {
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  if (!r.ok) throw new Error("Resend: " + (await r.text()));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  try {
    const b = await req.json();
    if (b.mode === "internal") {
      if (!Deno.env.get("WP_SECRET") || req.headers.get("x-wp-secret") !== Deno.env.get("WP_SECRET")) return json({ error: "não autorizado" }, 401);
      const link = b.link ? `<p style="margin:14px 0 0"><a href="${esc(String(b.link))}" style="display:inline-block;background:#1d1d1b;color:#fff;padding:11px 20px;border-radius:8px;text-decoration:none">Abrir na app</a></p>` : "";
      await resend({ from: FROM, to: [INTERNAL_TO], subject: String(b.title).slice(0, 200),
        html: layout(`<p style="margin:0 0 6px"><b>${esc(String(b.title))}</b></p><p style="margin:0">${esc(String(b.body || "")).replace(/\n/g, "<br>")}</p>${link}`, "Aviso automático da app whiteprints"),
        text: `${b.title}\n${b.body || ""}\n${b.link || ""}` });
      return json({ ok: true });
    }
    if (b.mode === "system_client") {
      if (!Deno.env.get("WP_SECRET") || req.headers.get("x-wp-secret") !== Deno.env.get("WP_SECRET")) return json({ error: "não autorizado" }, 401);
      const to = String(b.to || "").trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return json({ error: "email inválido" }, 400);
      await resend({ from: FROM, to: [to], reply_to: REPLY_TO, subject: String(b.subject || "whiteprints").slice(0, 200),
        html: layout(textToHtml(String(b.text || "")), "whiteprints · Silves · www.whiteprints.pt"), text: String(b.text || "") });
      return json({ ok: true });
    }
    if (b.mode === "client") {
      // só utilizadores com sessão válida na app
      const sbc = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
      const { data: u } = await sbc.auth.getUser();
      if (!u?.user) return json({ error: "sem sessão" }, 401);
      const { data: ok } = await sbc.rpc("wp_is_member");
      if (!ok) return json({ error: "não autorizado" }, 403);
      const to = String(b.to || "").trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return json({ error: "email inválido" }, 400);
      await resend({ from: FROM, to: [to], reply_to: REPLY_TO, subject: String(b.subject || "whiteprints").slice(0, 200),
        html: layout(textToHtml(String(b.text || "")), "whiteprints · Silves · www.whiteprints.pt"), text: String(b.text || "") });
      return json({ ok: true });
    }
    return json({ error: "pedido inválido" }, 400);
  } catch (e) { return json({ error: String(e) }, 500); }
});
