# whiteprints — app no browser

A mesma app do Mac, mas a correr numa página web: abre em qualquer computador (Safari, Chrome…), os dados ficam no Supabase e os ficheiros dos clientes também. Não é preciso instalar nada nem usar o Terminal.

**Como funciona:** os ficheiros desta pasta são só o "ecrã" (código). Ficam alojados no GitHub Pages (grátis). Tudo o que é vosso (clientes, trabalhos, ficheiros) fica no Supabase, atrás de email + palavra-passe. Só as duas contas que criarem lá conseguem ver dados.

Faça as partes 1 → 2 → 3, uma vez só (≈ 20 minutos).

---


## NOVO ASPETO E MENU SIMPLIFICADO (10 dez. 2026) — LER PRIMEIRO

- **Hoje sem scroll:** só três caixas (Por orçamentar, Por fazer, Por cobrar) que ocupam o ecrã; o que não couber fica em «+N mais».
- **Orçamento a 0 €:** «Enviar orçamento…» avisa e não deixa enviar se o total for 0 €.
- **Linhas guardadas sozinhas:** num trabalho existente, acrescentar/remover/editar uma linha guarda logo.
- **Entrega:** se propões outra data a um pedido do cliente, ele recebe um email «não conseguimos essa data» com a nova proposta; «Recusar» também indica a data pedida.
- **Números de trabalho:** nunca se reutilizam (contador permanente).
- **Segurança:** uploads de clientes só aceites para pedidos por enviar (máx. 8 ficheiros, 25 MB); pedido com limites de tamanho; o pedido de atualização do orçamento só avisa uma vez.
- Tema escuro «Noite», igual ao site (também nas páginas de pedido, orçamento e entrega).
- Menu numerado: Hoje, Agenda e Tarefas, Clientes, Trabalhos, Ficheiros, Catálogo (com a Calculadora lá dentro) | Relatório. Pesquisa em tudo com ⌘K (ou Ctrl+K). No telemóvel, barra em baixo com «Mais».
- **Hoje** simplificado: lista «Hoje e a seguir», «Por fazer», «Por cobrar» e o faturado do mês no canto. Sem frase do dia.
- **Catálogo e Calculadora** juntos: um só item no menu, com seletor «Itens do catálogo / Calculadora» e pesquisa nos itens.
- **Faturas** (novo, item 07): as 5 mais recentes, pesquisa por cliente/fatura e «+ Carregar fatura» (ligada a um trabalho ou só ao cliente). No trabalho há um bloco «Fatura» à parte dos ficheiros normais (podem ser várias) e a lista de Trabalhos mostra a etiqueta «Fatura».
- **Emails automáticos por cliente:** caixa «Emails automáticos» ao criar/editar o cliente. Desligada = o sistema não envia nenhum email automático a esse cliente (produção, pronto, entrega). Os avisos internos para info@ mantêm-se. **Requer correr o `supabase_setup.sql`.** Os botões manuais («Enviar aviso pronto», «Propor data») enviam sempre, com um aviso na janela.
- No trabalho, a seta ↗ ao lado do nome abre a ficha do cliente.
- **Pedido do cliente:** ao enviar o formulário, o pedido é aplicado logo (passa a «Em orçamento», com contactos, notas e ficheiros). Os ficheiros anexados abrem em pré-visualização grande. No Hoje há a caixa «Por orçamentar».
- **Entrega (cliente):** só confirma a data proposta, propõe outra ou pede contacto; não cancela nem reagenda. Há janelas «Tem a certeza?» nas decisões. O orçamento já não pede data de entrega.
- **Ficheiros** (novo): recentes e por cliente, com filtros Artes finais / Provas.
- Ações menos usadas (apagar, stand-by, cancelar, repetir, imprimir, bloquear entregas, definições da calculadora) estão no menu «⋯».
- Base de dados: nova coluna `auto_emails` nos clientes (correr o `supabase_setup.sql`). A função send-email não mudou desde o pacote anterior; se ainda não a atualizaram, atualizem.
- Ordem: 1) executar `supabase_setup.sql`; 2) atualizar o código da função `send-email`; 3) carregar os ficheiros para o GitHub **sem mexer em config.js nem CNAME**.

## Guardar sem fechar; orçamento sem valor no email (8 dez. 2026)
- **Guardar** num trabalho já não fecha a janela: aparece «Trabalho guardado com sucesso» e fica tudo aberto (num trabalho novo, ao guardar a janela reabre já com o trabalho guardado).
- A mensagem do **orçamento** deixou de mostrar o valor: diz que o orçamento está pronto, que pode ser visto no link (com a validade) e que o cliente o aprova, recusa ou sugere prazo na própria página.

---

## Limpar notificações (8 dez. 2026)
No sino 🔔 há agora **✕** em cada notificação (apaga só essa) e **Limpar tudo** (apaga todas, com confirmação). Não ficam guardadas. É preciso correr o `supabase_setup.sql`.

---

## Tratamento por «tu» (8 dez. 2026)
Todos os textos para o cliente (emails automáticos, mensagens preparadas, páginas de pedido, orçamento e entrega, e os erros que o cliente vê) passaram a tratar por **tu**. É preciso correr o `supabase_setup.sql` (os emails automáticos vêm de lá) e substituir os ficheiros no GitHub.

---

## Formulário do cliente simplificado (8 dez. 2026)
O formulário (pedido.html) ficou só com: **Detalhes do pedido** (caixa grande, com o pedido para descrever o projeto e as quantidades), **Para quando precisa**, **Arte final** (já tenho / preciso de design, com ficheiros) e **Contactos** (telemóvel, WhatsApp; email só se ainda não o tivermos). Saíram o nome e a secção «O que precisa?». É preciso **correr o `supabase_setup.sql`** (a validação passou a exigir os detalhes em vez das categorias). Ao «Aplicar» um pedido, o trabalho passa a «Em orçamento» sem linhas: o texto do cliente fica nas Notas e as linhas preenchem-se à mão.

---

## FASE 3 · avisos automáticos e agendamento de entregas (8 dez. 2026)
**Para instalar (nesta ordem):**
1. Cópia de segurança. Depois corra o `supabase_setup.sql` inteiro no SQL Editor.
2. **Atualize a função de email:** Supabase → Edge Functions → `send-email` → substitua o código pelo de `supabase_functions/send-email/index.ts` → Deploy (tem um modo novo, para os avisos automáticos ao cliente).
3. Confirme que existe a linha `app_url` em `app_settings` com o endereço da app (ex.: `https://app.whiteprints.pt/`): é com ela que se criam os links dos emails. (Se faltar: `insert into app_settings(key,value) values ('app_url','https://app.whiteprints.pt/') on conflict (key) do update set value = excluded.value;`)
4. No GitHub, substitua os ficheiros (sem tocar em `config.js`, `CNAME`, etc.). Novo: `entrega.html`.

**O que faz**
- **Em produção:** ao passar o trabalho a «Em produção», o cliente recebe automaticamente um email («está em produção»). Uma só vez por trabalho.
- **Completo:** ao passar a «Completo», o cliente recebe automaticamente o email «está pronto — escolha a entrega», com o botão para escolher dia e período. Se o prazo é **hoje, amanhã ou já passou**, não segue esse email: a app abre uma janela para **escolher nós a data**; o cliente recebe a proposta e pode **confirmar**, **propor outra data** ou **pedir para ser contactado**.
- **Página do cliente** (`entrega.html?t=…`): períodos de manhã (9h–13h) e tarde (14h–18h), só dias úteis (sem fins de semana nem feriados nacionais), a partir do dia útil seguinte e com pelo menos 12 h de margem; máximo 2 entregas por período; qualquer evento da Agenda conta como 1; períodos bloqueados aparecem riscados.
- **Aprovação nossa:** todos os pedidos e reagendamentos aparecem no trabalho («Entrega pedida pelo cliente») com **Aprovar / Propor outra data / Recusar**, e no sino (e por email para info@). Pedidos por aprovar reservam o período. Ao aprovar, o cliente recebe email de confirmação e cria-se um evento «Entrega» na Agenda. Um pedido de reagendamento só substitui a entrega confirmada quando o aprovamos.
- **Cancelar/reagendar** pelo mesmo link até 24 h antes. Cancelar uma entrega pela app avisa o cliente e pede nova data.
- **Bloquear entregas:** botão na página «Agenda e Tarefas» (por dia e período) e novo tipo de evento **«Bloqueia entregas»**, que fecha o período onde cai.
- Se o cliente não tiver email, nada é enviado (a app continua a funcionar).
- Assinatura dos emails automáticos: a da pessoa que está a usar a app (André Preguiça / Marina Carvalho).
- **Não testado:** envio real pelo Resend dos novos emails, nem a app no teu Supabase; só o fluxo completo em simulação (produção, pronto, escolha, aprovação, reagendamento, cancelamento, proposta, bloqueios, acesso anónimo sem acesso a tabelas).

---

## FASE 2b · email automático (8 dez. 2026)
**O que faz:** (1) no «Enviar orçamento…» / «Enviar pedido…» há agora **Enviar email agora** (revê a mensagem e carrega; segue de `encomendas@whiteprints.pt`, com resposta para `info@whiteprints.pt` e assinatura André Preguiça ou Marina Carvalho, conforme quem está a usar a app). Continuam os botões Copiar, WhatsApp e Abrir no email. (2) Novo pedido, orçamento aprovado/recusado e pedido de atualização geram **um email para info@whiteprints.pt**. O sino ficou flutuante (preto e branco, canto superior direito). Saiu o campo «Responsável» do trabalho. A caixa «Detalhes do pedido» do cliente ficou maior.

**Pedido ao cliente (atualização):** «+ Pedido ao cliente» pede, para cliente novo, o **nome e o email**; o link segue **logo por email** (para qualquer cliente que tenha email) e a janela mostra o resultado, com Reenviar / WhatsApp / Copiar. O formulário do cliente deixa de pedir o email quando já o temos. O sino passou para o **canto inferior direito**.

**Ativar o email (uma vez, ≈ 15 min, sem Terminal):**
1. **Resend:** em resend.com → API Keys → crie uma chave («Sending access») e copie-a.
2. **Supabase → Edge Functions → Deploy a new function → Via Editor**; nome exato `send-email`; apague o código de exemplo e cole o conteúdo de `supabase_functions/send-email/index.ts`; Deploy. Depois, em **Edge Functions → send-email → Details**, desligue **«Verify JWT with legacy secret»** (a função faz a sua própria verificação).
3. **Supabase → Edge Functions → Secrets:** acrescente `RESEND_API_KEY` = a chave do passo 1, e `WP_SECRET` = uma palavra-passe longa inventada por si (copie-a, vai precisar dela no passo 5).
4. **Supabase → Database → Extensions:** ative **pg_net**.
5. **SQL Editor:** corra o `supabase_setup.sql` (como sempre) e depois isto, com os seus valores:
```
insert into app_settings(key,value) values
 ('email_fn_url','https://SEU-PROJETO.supabase.co/functions/v1/send-email'),
 ('email_secret','A-MESMA-WP_SECRET-DO-PASSO-3'),
 ('app_url','https://app.whiteprints.pt/')
on conflict (key) do update set value = excluded.value;
```
(O endereço do projeto está em Project Settings → API → Project URL. Se ainda não tiver `app.whiteprints.pt`, ponha o endereço atual da app.)
6. Teste: crie um pedido, abra o link e preencha-o → deve chegar um email a info@. Depois envie um orçamento a si próprio com «Enviar email agora».

Se algo não estiver configurado, a app não bloqueia: o aviso aparece no sino e a janela de envio sugere «Abrir no email» ou «WhatsApp». **Não testado:** a função com o Resend real (só a parte da app e da base de dados foi testada com simulação).

---

## FASE 2 · pedidos e orçamentos por link (8 dez. 2026) — LER A SEGUIR À FASE 1
**Como atualizar (nesta ordem):**
1. **Cópia de segurança** dos dados no Supabase (Database → Backups) e dos ficheiros atuais do GitHub.
2. No Supabase → **SQL Editor**, cole todo o `supabase_setup.sql` e carregue em Run (pode repetir sem problema).
3. No Supabase → **Storage** → bucket `whiteprints-files` → definir **limite de tamanho por ficheiro** (ex.: 25 MB), porque os clientes passam a poder enviar ficheiros.
4. No GitHub, substitua os ficheiros pelos desta pasta, **sem tocar** em `config.js`, `index.html`, manifest, `assets`, `icons`, `vendor` nem no ficheiro `CNAME`. Ficheiros novos: `pedido.html`, `orcamento.html`, `publico.css`, `app/publico.js`.

**O que há de novo**
- **+ Pedido ao cliente** (Trabalhos): cria um trabalho «Pedido recebido» e um link único, de uso único, para o cliente preencher (email e telemóvel obrigatórios, «tem WhatsApp», uma ou mais categorias, medidas opcionais, detalhes, prazo pretendido, arte final ou «preciso de design»). Há uma mensagem pronta com botões Copiar / WhatsApp / Email.
- Quando o cliente preenche, o trabalho mostra «preenchido». **Aplicar e passar a Em orçamento** copia os dados para o cliente e cria as linhas (a preço 0 para preencher).
- **Orçamento por link:** «Enviar orçamento…» dá a mensagem com o link. O cliente aprova (→ Adjudicado), recusa (→ Cancelado) ou propõe um prazo. Validade de 7 dias úteis; depois disso «Aprovar» desaparece e surge «Pedir atualização do orçamento» (no trabalho: «Renovar validade (hoje)»).
- **Sino 🔔** no topo: link aberto, orçamento aberto, novo pedido, orçamento aceite/recusado, pedido de atualização, tempo de leitura.
- Ainda **não há email automático** (fica para a Fase 3, com Resend): por agora usa-se a mensagem pronta.

**Endereço próprio (recomendado)** para os links não mostrarem o nome do GitHub: no domínio whiteprints.pt crie um registo **CNAME** `app` → `<utilizador>.github.io`; no GitHub → Settings → Pages → **Custom domain** = `app.whiteprints.pt` e ative **Enforce HTTPS**. Nunca apague o ficheiro `CNAME` do repositório.

**Testado:** fluxo completo em base de dados e browser de teste (pedido, sino, aplicar, orçamento, aprovar, expirado, segurança do acesso anónimo, migração repetida). **Não testado:** Supabase real, GitHub Pages, iPhone, upload real para o Storage, subdomínio.

---

## FASE 1 · simplificação (8 dez. 2026) — LER PRIMEIRO
Esta secção **substitui** o que as secções mais antigas abaixo dizem sobre orçamentos, avenças, provas, fases, prioridade, custos/margens e fornecedores nas linhas.
- **Estados** de um trabalho: Pedido recebido → Em orçamento → Adjudicado → Em criação → **Em prova** → Em produção → Completo → Entregue, e **Cancelado** (reabre só para «Em orçamento»). «Em criação» só existe se há uma linha de Design; «Em produção» só se há alguma linha que não seja Design; «Em prova» pode saltar-se («Saltar para…»). Anda-se um passo de cada vez. Stand-by continua a ser à parte.
- **Orçamento = estado «Em orçamento».** No trabalho, botão **Imprimir orçamento** (PDF pelo browser) com a validade de **7 dias úteis** (sem fins de semana nem feriados nacionais), contada desde o dia em que o trabalho entrou em «Em orçamento». Deixou de haver página/numeração de orçamentos.
- **Número de encomenda:** 4 algarismos, só números, mostrado como **#0012** (lista, janela do trabalho, Hoje, Agenda, Relatório, PDF). Substitui T-AAAA-NNN e ORC-… . Os trabalhos que já existiam foram numerados 0001… por ordem de criação; orçamentos por aceitar viraram trabalhos («Em orçamento»; os recusados, «Cancelado»).
- **Sem nome do trabalho:** aparece só «#número · cliente». O nome antigo foi copiado para o início das **Notas** (exceto os automáticos «Cliente — ORC-…»).
- **Removido:** prioridade do trabalho (as tarefas mantêm a sua), provas digital/física, fases Design/Impressão/Outros e «Passar à impressão», custos/margens/fornecedores nas linhas, Orçamentos, Avenças.
- **Trabalhos:** uma lista só, ordenada pelo prazo de entrega, com etiquetas Design/Impressão/Mão de obra/Outro por linha e filtro por categoria. A categoria de cada linha mantém-se (alimenta o Relatório).
- **Agenda e Tarefas:** uma só página; calendário à esquerda e painel de Tarefas à direita (por baixo no telemóvel). A página Tarefas foi retirada do menu.
- **Hoje:** o bloco «Provas» passou a «Em prova» (trabalhos nesse estado); os cartões de contagem incluem «Pedido recebido» e «Em prova».
- **Menu:** Hoje, Agenda e Tarefas, Clientes, Trabalhos, Catálogo, Calculadora | linha | Relatório.
- **Para atualizar (por esta ordem):** 1) **Cópia de segurança** na app; 2) Supabase → SQL Editor → colar o novo `supabase_setup.sql` → Run (faz a migração; é repetível; apaga as tabelas de orçamentos e avenças e as colunas de custo/prova/prioridade); 3) substituir os ficheiros no GitHub (`app/`, `styles.css`, `supabase_setup.sql`, `LEIA-ME.md`) — **não** mexer em `config.js`, `index.html`, `manifest.webmanifest`, `assets/`, `icons/`, `vendor/` nem no ficheiro `CNAME`.

## Parte 1 — Supabase (a base de dados)

1. Entre em supabase.com, crie conta (ou reutilize a que já tem) e clique em **New project**. Nome: `whiteprints`. Escolha uma região na Europa. Guarde a palavra-passe da base de dados num sítio seguro (não a vai usar na app).
2. Crie as **duas contas de utilizador** (André e Marina): menu **Authentication → Users → Add user → Create new user**. Email + palavra-passe para cada uma, e deixe ligada a opção **Auto Confirm User**.
3. Em **Authentication**, nas definições de início de sessão (*Sign In / Providers*), **desligue "Allow new users to sign up"**. Assim ninguém mais se consegue registar.
   *(Mesmo que se esqueça disto, a app só mostra dados a emails que estejam na lista criada no passo 4.)*
4. **SQL Editor → New query**. Abra o ficheiro `supabase_setup.sql` desta pasta com o TextEdit, copie **tudo**, cole no Supabase e clique **Run**. Deve aparecer "Success". Se criar outra conta mais tarde, volte a colar e correr o mesmo ficheiro (não apaga nada).
5. Copie dois valores: em **Project Settings → API** (ou no botão **Connect**):
   - **Project URL** (`https://xxxx.supabase.co`)
   - a chave **anon / public** (também pode aparecer como *publishable*).

   ⚠️ **Nunca** use a chave `service_role` / *secret*. A `anon` pode ser pública: sozinha não dá acesso a nada.

---

## Parte 2 — GitHub (onde a página fica alojada, grátis)

1. Em github.com crie conta e clique em **New repository**. Nome: `whiteprints`. Escolha **Public** (o GitHub Pages gratuito só funciona com repositório público) e **Create repository**.
2. Na página do repositório clique em **uploading an existing file** e arraste para lá o **conteúdo desta pasta**: as pastas `app`, `assets`, `vendor` e os ficheiros `index.html`, `config.js`, `styles.css` (e `.nojekyll`, que é invisível no Mac — se não o conseguir ver, não faz mal). Se o Safari não aceitar as pastas, use o Chrome. Clique **Commit changes**.
3. Abra o ficheiro `config.js` no GitHub (ícone do lápis ✏️), cole o **Project URL** e a chave **anon** entre as aspas e faça **Commit changes**.
4. **Settings → Pages**. Em *Source* escolha **Deploy from a branch**, branch **main**, pasta **/ (root)**, **Save**. Ao fim de um ou dois minutos o GitHub mostra o endereço da app, do género `https://O-SEU-UTILIZADOR.github.io/whiteprints/`.

> O repositório público só contém o código da app — não tem nenhum dado vosso nem palavras-passe. A página tem `noindex` para não aparecer no Google.

---

## Parte 3 — Usar

1. Abra o endereço, entre com o email e palavra-passe criados na Parte 1 e escolha **André** ou **Marina** (serve para as tarefas e "quem faz o quê"; pode trocar em *Trocar de pessoa*).
2. Guarde o endereço nos favoritos. No Safari mais recente pode também usar **Ficheiro → Adicionar ao Dock** para ter um ícone como uma app.
3. Primeiros passos: **Catálogo** → defina os preços → **Clientes** → **+ Novo cliente** → **+ Trabalho** (fica «Em orçamento») → **Imprimir orçamento**.

### No iPhone (como uma app)

1. No **Safari** do iPhone abra o endereço da app e entre com o email e a palavra-passe.
2. Toque em **Partilhar** (quadrado com seta) → **Adicionar ao ecrã principal** → **Adicionar**.
3. Fica um ícone da whiteprints no ecrã principal; abre em ecrã inteiro, sem barra do Safari, com os mesmos dados do Mac. Cada pessoa instala no seu telemóvel (tem de estar ligada à internet — não funciona offline).

No telemóvel pode consultar clientes, ver "Hoje", marcar tarefas como feitas, e juntar fotos ou ficheiros a um trabalho (a app oferece a fototeca ou a câmara). Precisa de HTTPS, que o GitHub Pages já dá.
Se depois de uma atualização continuar a ver a versão antiga, feche a app (deslize para cima) e abra outra vez.

*Se preferir não editar o `config.js`:* deixe-o vazio; a app pede o URL e a chave num ecrã "Ligar à cloud" e guarda-os nesse browser (uma vez em cada computador).

---

## O que a app faz (igual à app do Mac)

- **Hoje**: frase do dia com símbolo do momento do dia (madrugada 00–06h, amanhecer 06–09h, dia 09–17h, entardecer 17–20h, noite 20–00h; pela hora do computador) numa faixa escura; 366 frases em `app/frases.js`, uma por dia, sem repetir no mesmo ano, igual para os dois), atrasos, próximos 7 dias, as minhas tarefas e contagem por estado.
- **Clientes** + ficha (trabalhos, agenda, ficheiros, contactos) · **Trabalhos** (uma só lista, número de encomenda #0001, etiquetas de categoria, filtro por categoria/estado/responsável, ordenada pelo prazo de entrega; repetir trabalho) · **Agenda e Tarefas** (calendário à esquerda, tarefas à direita) · **Catálogo** · **Calculadora** · **Relatório**.
- **Apagar**: botão **Apagar** em clientes e trabalhos (dentro do trabalho). Pede sempre confirmação. Apagar um *trabalho* remove os itens e tarefas dele (os ficheiros ficam no cliente). Apagar um *cliente* apaga também todos os trabalhos, contactos, tarefas e ficheiros dele. Não há como desfazer: use a *Cópia de segurança* antes, se tiver dúvidas. Para um trabalho que já não vai avançar, prefira **Cancelar trabalho** (fica guardado).
- **Pagamento dos trabalhos**: na janela do trabalho, **Por pagar / Parcialmente pago / Pago**. Em «Parcialmente pago» indica o valor já pago e a app mostra o que falta (sobre o total com IVA). Os trabalhos já marcados como pagos continuam pagos. A coluna *Pagamento* aparece nas listas de trabalhos.
- **Alertas de cobrança**: um trabalho só entra em alerta quando está **Completo** ou **Entregue** e ainda não está pago (ou só parcialmente). Passa a **«Em atraso»** 1 dia depois de ficar Completo (antes disso aparece «Por cobrar»). Aparece em **Hoje → Por cobrar**, agrupado **por cliente** (nome, nº de trabalhos e total em falta); ao clicar no cliente abre um pop-up com os trabalhos, **Marcar como pago** por trabalho e **Marcar todos como pagos**, numa faixa no topo do trabalho (com o mesmo botão) e na coluna *Pagamento* das listas. Marcar como pago passa o trabalho a «Pago».
- **Calculadora**, com quatro separadores (não está ligada aos orçamentos; preços sem IVA):
  - **Impressão**: três tipos — *Fotográfica / cartaz* (custo + margem), *Plantas a cores* e *Plantas a preto*. Nas plantas escolhe entre **por tabela de formato** (escolhe só A0, A1, A2 ou A3 — não pede largura nem comprimento; o preço é o da tabela mais o ajuste pelo rolo) e **por custo + margem** (aí pede largura e comprimento), sem mão de obra nem custos fixos. O papel conta sempre pela largura total do rolo. Cada formato tem um **rolo de referência**: se escolher outro rolo, o preço sobe ou desce pela diferença do custo do papel. **Gerir rolos** cria, edita e apaga rolos.
  - **Vinil de recorte**: várias linhas de vinil (largura e comprimento de cada uma), fita de transferência e acabamentos extra. Roda o trabalho para gastar menos vinil, soma 20 cm de sobra por linha e 5% de desperdício, e cobra a área do retângulo do trabalho. **Gerir vinis** (largura e custo por m²) e **Gerir fitas** (largura, comprimento e preço do rolo) criam, editam e apagam.
  - **Cartões de visita**: escolhe só frente ou frente e verso, a quantidade e se tem cantos redondos. Usa a tabela de packs (100, 250, 500, 1000); quantidades fora da tabela usam o preço por unidade do escalão mais baixo, sem passar o preço do escalão seguinte (450 custam como 500; menos de 100 usam o preço do pack de 100; mais de 1000 o do pack de 1000). Cantos redondos: +20 € por 1000, proporcional abaixo. Mostra só o preço total e o preço por cartão. **Editar preços** altera a tabela.
  - **Flyers**: formato A6 ou A5, só frente ou frente e verso e quantidade, com a mesma regra dos cartões (tabela de packs 100/250/500/1000; fora da tabela usa o preço por unidade do escalão mais baixo, sem passar o escalão seguinte). **Editar preços** altera a tabela do formato escolhido. Nome no catálogo: «Flyers A6 - Frente e Verso - Pack 250».
  - **Guardar no catálogo** (em todos os separadores): cria um item com o preço de 1 cópia, IVA 0%, ou atualiza o preço se já existir um com o mesmo nome. Nomes: «Impressão de Grandes Formatos - Fotografia/Cartaz - 0,8 x 1 m» (nas plantas: «… - Plantas a Cores - A1» ou «… - Plantas a Preto - 0,8 x 1 m»; categoria Impressão), «Vinil de Recorte - 0,5 x 1 m» (categoria nova *Vinil de recorte*; com várias linhas, o nome lista-as e o preço é o total) e «Cartões de Visita - Frente e Verso - Pack 250 - Cantos redondos».
  - **Editar custos e margem** (em cada separador): tinta, máquina, mão de obra, tempos, custos fixos, margem, desperdício, sobras, arredondamento, preços por formato e rolos de referência. Ficam guardados e partilhados entre os dois.
- **Agenda**: calendário partilhado (vistas **Mês / Semana / Lista**) para reuniões, instalações, visitas a clientes e entregas. Cada evento tem data (um ou vários dias, ou dia inteiro), hora, local, quem vai (André, Marina ou toda a equipa), cliente e trabalho. Os **prazos dos trabalhos** e as **tarefas com data** aparecem sozinhos (a tracejado); pode escondê-los ou filtrar por pessoa. Em cada evento, **Adicionar ao calendário (.ics)** passa-o para o Calendário da Apple/Google (é uma cópia: alterações posteriores não se sincronizam). Os próximos 7 dias aparecem também em *Hoje*, e há um separador *Agenda* na ficha do cliente e do trabalho.
- **Ficheiros** guardados na cloud, organizados por cliente e trabalho; só a arte final aprovada passa para o trabalho repetido.
- **Cópia de segurança** (menu lateral): descarrega um ZIP com um CSV por tabela. Os ficheiros de clientes não vão no ZIP — ficam no Supabase.
- **Exportar PDF**: abre a janela de impressão; escolha *Guardar como PDF*.

## Se algo correr mal

| Sintoma | O que fazer |
|---|---|
| Ecrã "Ligar à cloud" | O `config.js` está vazio ou mal gravado — cole outra vez o URL e a chave. |
| "Email ou palavra-passe incorretos" | Confirme a conta em *Authentication → Users* (e que tem *Auto Confirm*). |
| "Sem acesso" | A conta foi criada depois de correr o SQL: corra `supabase_setup.sql` outra vez. |
| "Invalid API key" / erros de ligação | A chave foi copiada incompleta, ou é a errada (use a `anon`). |
| Alterações não aparecem no GitHub Pages | Aguarde 1–2 minutos e recarregue com ⌘⇧R. |
| No iPhone, "Exportar PDF" ou descarregar um ficheiro não faz nada | Abra a app no Safari normal (não no ícone do ecrã principal) e tente aí; se mesmo assim falhar, faça o PDF no Mac. |
| Não consigo enviar um ficheiro grande (vídeo) | O Supabase limita o tamanho por ficheiro no plano gratuito; para vídeos grandes guarde-os noutro sítio e registe o nome no trabalho. |

## Atualizar a app

### Versão com frase do dia, flyers, margens iguais nos ecrãs largos, alertas de cobrança, pagamento parcial, cartões de visita e «Guardar no catálogo» (atualização)

1. No Supabase: **SQL Editor → New query**, cole o conteúdo do novo `supabase_setup.sql` e **Run**. É seguro repetir: não apaga dados, só acrescenta o alerta de cobrança, o pagamento parcial, a categoria «Vinil de recorte» e o que já faltava.
2. No GitHub: **Add file → Upload files** e envie por cima: a pasta `app` (inclui `agenda.js`, `calc.js` e `frases.js`), `index.html`, `styles.css` e `manifest.webmanifest`. Não mexa no `config.js`. *Commit changes*.
3. Aguarde 1–2 minutos e recarregue com ⌘⇧R. No iPhone, feche e abra a app.

### Outras atualizações

Se receberem uma versão nova, no GitHub abra o ficheiro, ✏️ editar, cole o novo conteúdo e *Commit*; ou **Add file → Upload files** por cima. O `config.js` mantém-se como está.

## Alojar noutro sítio (em vez do GitHub)

É um site estático: serve qualquer alojamento de ficheiros. Cloudflare Pages e Netlify têm planos gratuitos com envio por arrastar a pasta — mas confirme as condições atuais no site deles. Qualquer um serve; o Supabase é que guarda os dados.

## Telefones e preçário de design
- **Telefones** (clientes e contactos): ao guardar, ficam no formato `+351 912 345 678` (fixos incluídos, ex. `+351 282 345 678`). Sem indicativo assume-se +351; `00351…` e `+351…` normalizam-se; números estrangeiros mantêm o indicativo. Número inválido mostra aviso e não grava. O `supabase_setup.sql` corrige de uma vez os números já existentes (repetível; estrangeiros ficam como estão). Fornecedores e o telefone da empresa nos orçamentos não foram alterados.
- **Design Gráfico** (catálogo, categoria «design», sem IVA): Cartão de Visita 30 €, Preçário 35 €, Folheto/Flyer 45 €, Menu 65 €, Logotipo 90 €, Revisão 15 €, Redesign 40 €. «Outros serviços» é sob orçamento (sem item). Edite-se no separador Catálogo.

## Mão de obra e ficheiros nos orçamentos
- **Calculadora → separador «Mão de obra»:** horas × valor por hora × nº de trabalhadores, mais um extra único opcional (deslocação, material…). Valor por hora por defeito 25 € (botão «Editar valor por hora»; guarda-se nas definições). Sem IVA. «Guardar no catálogo» cria/atualiza o item «Mão de Obra - 3 h - 2 trabalhadores» (+ « + extra»), categoria nova **Mão de Obra**, IVA 0 %, para usar nos orçamentos.
- **Ficheiros no orçamento:** na janela de cada orçamento (depois de guardado) há «Ficheiros do orçamento» para anexar, por exemplo, o orçamento gerado no Vendus (tipo novo «Orçamento»). Abrir, descarregar e remover como nos outros ficheiros; versões v1, v2… se repetir o nome. Aparecem também nos Ficheiros do cliente (coluna «Ligado a»). Se o orçamento for apagado, o ficheiro fica no cliente.
- **Base de dados:** correr o novo `supabase_setup.sql` (categoria «mao de obra», `files.quote_id`, tipo «orçamento»; repetível).

## Objetivo mensal no Hoje
- Na página Hoje, por cima dos estados, quatro mosaicos: anel com a % do objetivo, **Faturado** (este mês), **Objetivo** (botão «Editar») e **Falta** (com os dias que restam no mês; quando o objetivo é atingido passa a «Excedido» a verde).
- **Faturado no mês** = total (com IVA, como na app) dos trabalhos que passaram a **Completo/Entregue** durante o mês corrente (data em que ficaram Completo). Se um trabalho voltar atrás de Completo, deixa de contar.
- **Objetivo:** um valor único e partilhado pelos dois, 2500 € por defeito, guardado na base de dados (`meta`, chave `monthly_goal_cents`). Requer o novo `supabase_setup.sql` (repetível).
- Os números dos mosaicos do objetivo usam a letra normal da app (sem itálico), 21 px no Mac e 16 px no telemóvel.

## Categoria por item, fases e provas
- **Categoria por linha:** cada linha de um orçamento ou trabalho tem uma coluna «Categoria» (Design, Impressão, Mão de obra, Outro). Vem do catálogo (design → Design; cartões, flyers, vinil e têxtil DTF → Impressão; mão de obra → Mão de obra) e pode ser mudada. Nas **linhas livres** o seletor fica destacado a laranja e é preciso escolher antes de guardar. O campo «Categoria» saiu do cabeçalho do trabalho.
- **Trabalhos por secções:** *Design* (tem pelo menos uma linha de design), *Impressão* (tem impressão, sem design) e *Outros* (fotografia, vídeo, redes sociais e trabalhos só de mão de obra; só aparece se tiver trabalhos e fica no fim). A mão de obra nunca decide a secção. Os trabalhos que já existiam ficam todos em Impressão.
- **Design:** prova digital (ficheiro) com setas ← → e pontos de progresso: «Por começar → Em criação → Prova enviada → Prova aprovada» (a prova física da impressão funciona da mesma maneira). Ao chegar a «Prova aprovada» abre o pop-up **«Design concluído — este trabalho vai ser impresso?»**: *Não, concluir o trabalho* (fica Completo), *Sim, vai ser impresso* ou *Ainda não* (o botão «Decidir impressão…» volta a abri-lo). Em «Sim» abre a janela **«Passar à impressão»**: acrescentam-se linhas do catálogo ou livres (a categoria vem já em Impressão), escolhe-se o **responsável pela impressão** (Marina ou André) e se o trabalho **entra como «Em produção» ou «Adjudicado»** (para ainda mostrar a prova física). Depois passa à secção Impressão.
- **Responsável:** continua guardado em cada trabalho e tarefa (e nos filtros e na janela de edição), mas já não aparece nas listas nem no Hoje. Em trabalhos novos (e orçamentos aceites) com linhas de design, o responsável vem por defeito a Marina (`DESIGN_OWNER_NAME` em `app/core.js`).
- **Impressão:** prova física opcional (imprimir e mostrar ao cliente) enquanto o trabalho está «Adjudicado»: Não precisa → («Criar prova») Por iniciar → Em produção → Apresentada ao cliente → Aprovada. Em «Por iniciar» há um ✕ para voltar a «Não precisa» se o cliente dispensar a prova. Ao marcar «Aprovada» abre o pop-up «Avançar para a produção?» (pode responder «Ainda não» se o cliente quiser esperar). Passar a produção com a prova por aprovar só avisa, não bloqueia.
- **Novo estado «Em criação»** (também no Hoje, na fila de estados). A secção **Provas** do Hoje lista as provas digitais enviadas/aprovadas e as físicas por tratar.

## Objetivo por mês, comparação e relatório mensal
- O objetivo passa a ser guardado **por mês** (`meta`, chaves `goal:AAAA-MM`). Ao mudar o do mês corrente, os meses anteriores sem registo ficam com o valor antigo (2500 €) e os seguintes herdam o novo.
- No Hoje, por baixo do objetivo, uma faixa discreta com o mês anterior (faturado, comparação com o mesmo dia, objetivo, o que ficou a faltar) e o link «Ver relatório mensal →».
- **Relatório** (barra lateral): setas de mês, faturado com comparação (no mês corrente, com o mesmo dia do mês anterior), objetivo editável, nº de trabalhos, valor médio, gráfico dos últimos 12 meses com a linha do objetivo, por categoria (das linhas dos trabalhos), maiores clientes e lista dos trabalhos faturados. «Guardar em PDF» abre a impressão do browser.
- **Atualização:** voltar a correr o `supabase_setup.sql` (repetível; migra os dados existentes) e depois substituir os ficheiros no GitHub.

## Calculadora: folhas A3–A6
- Separador novo **«Folhas A3–A6»**: escolhe formato, gramagem, só frente ou frente e verso e a quantidade de folhas. Preço por folha (sem IVA) tirado do Vendus; o **frente e verso é sempre 2× a frente**.
- Preços da frente (€): A3 120 g 0,30 · 170 g 1,10 · 250 g 1,68 · 300 g 1,90 · 350 g 2,00 | A4 90 g 0,14 · 100 g 0,15 · 170 g 0,40 · 250 g 0,80 · 300 g 0,90 | A5 170 g 0,38 · 250 g 0,42 | A6 300 g 0,30. Editáveis em «Editar preços» (ficam guardados e partilhados). Não precisa de alterar a base de dados.
- «Guardar no catálogo» guarda o preço de **1 folha** com o nome «Impressão Cor - Frente e Verso - A4 - 250g» (IVA 0 %, categoria Impressão); a quantidade põe-se na linha do orçamento.

- **IVA por defeito 0 %** (somos isentos): linhas livres, itens novos do catálogo e linhas sem IVA indicado ficam a 0 %. Os valores já gravados não mudam; continua a poder escrever-se outro IVA numa linha.

- **Página Hoje (blocos):** seis blocos equilibrados em duas colunas — Atrasado | Agenda · 7 dias, Por cobrar | A vencer · 7 dias, Provas | As minhas tarefas. Cada bloco tem sempre 3 espaços (vazios dizem «Nada a apontar») e, se houver mais, «Ver todos (n)» expande no próprio bloco. Em ecrãs estreitos passam a uma coluna.
- **Fatura (Vendus):** o campo «Fatura» saiu da janela do trabalho (a janela fica 3 + 3 campos). Os números já guardados mantêm-se na base de dados.

- **Stand-by:** em cada trabalho (ainda não completo) há o botão «⏸ Stand-by». O trabalho fica guardado com o mesmo estado, mas sai da lista principal, do Hoje (atrasados, a vencer, provas, números por estado) e das contas; aparece na secção «Em stand-by» (fechada) no fim de Trabalhos. «▶ Retomar» devolve-o ao estado em que estava. Um trabalho em stand-by não muda de estado até ser retomado.
- **Barra lateral:** o Relatório fica sozinho por baixo de uma linha de separação, depois de Calculadora. O cumprimento do Hoje ficou mais pequeno.


## Orçamento por link também para trabalhos criados por nós (14/12/2026)
- Em qualquer trabalho «Em orçamento» aparece a faixa **«Orçamento por link»** com **Copiar link** e **Enviar orçamento…** — mesmo que o cliente não tenha feito o pedido pelo formulário.
- O link é criado na primeira vez que copiam ou enviam. O cliente abre `orcamento.html`, vê as linhas e o total e pode **aprovar** (passa a Adjudicado, com aviso no sino e email), **recusar** (passa a Cancelado) ou, se expirou, pedir atualização.
- Se o trabalho foi criado há mais de 7 dias úteis, ao enviar a validade é renovada para hoje (para o cliente não receber um orçamento já expirado).
- Um orçamento a 0 € não é enviado (aparece um aviso para acrescentar os preços).
- Não precisa de alterar a base de dados: basta substituir `app/dialogs.js` no GitHub.

## Ligação ao site whiteprints.pt
O site usa o mesmo Supabase, no esquema `site`. Ao alterar a app, não mudar o nome nem apagar o que o formulário do site usa (ver o documento «whiteprints-site-e-app-regras» no projeto).
