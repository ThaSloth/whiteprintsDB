-- =====================================================================================
-- whiteprints · configuração da base de dados no Supabase (executar UMA vez)
-- =====================================================================================
-- Como usar: Supabase → SQL Editor → New query → colar TUDO → Run.
-- ANTES de correr: crie os utilizadores (Authentication → Users → Add user, com
-- "Auto Confirm User" ligado) e desligue o registo livre (ver LEIA-ME).
-- Quem existir em Authentication → Users no momento em que este script corre fica
-- autorizado a usar a app. Pode voltar a correr o script sem perder dados.
-- =====================================================================================


-- 1. TABELAS ---------------------------------------------------------------------------
-- Dinheiro em cêntimos (BIGINT). Datas em DATE.

CREATE TABLE IF NOT EXISTS meta (
    key    TEXT PRIMARY KEY,
    value  TEXT NOT NULL
);

-- Quem pode entrar na app (emails). Só é lido pela função wp_is_member().
CREATE TABLE IF NOT EXISTS team_members (
    email  TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS users (
    id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name    TEXT NOT NULL,
    email   TEXT UNIQUE,
    active  BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS clients (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name        TEXT NOT NULL,
    tax_id      TEXT,
    email       TEXT,
    phone       TEXT,
    address     TEXT,
    source      TEXT NOT NULL DEFAULT 'outro'
                CHECK (source IN ('formulario','email','whatsapp','telefone','recomendacao','redes sociais','presencial','outro')),
    status      TEXT NOT NULL DEFAULT 'lead'
                CHECK (status IN ('lead','ativo','recorrente','inativo')),
    vendus_ref  TEXT,
    notes       TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS contacts (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id   BIGINT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    role        TEXT,
    email       TEXT,
    phone       TEXT,
    is_primary  BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS suppliers (
    id     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name   TEXT NOT NULL,
    email  TEXT,
    phone  TEXT,
    notes  TEXT
);

CREATE TABLE IF NOT EXISTS catalog_items (
    id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name             TEXT NOT NULL,
    category         TEXT NOT NULL DEFAULT 'outro'
                     CHECK (category IN ('impressao','vinil de recorte','textil dtf','redes sociais','foto e video','design','mao de obra','outro')),
    unit             TEXT NOT NULL DEFAULT 'un',
    unit_price_cents BIGINT NOT NULL DEFAULT 0,
    vat_rate         NUMERIC(5,2) NOT NULL DEFAULT 0,
    description      TEXT,
    active           BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS jobs (
    id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    reference        TEXT NOT NULL UNIQUE,          -- número de encomenda: 0001, 0002… (mostra-se «#0001»)
    client_id        BIGINT NOT NULL REFERENCES clients(id),
    category         TEXT NOT NULL DEFAULT 'outro'
                     CHECK (category IN ('impressao','vinil de recorte','textil dtf','redes sociais','foto e video','design','mao de obra','outro')),
    status           TEXT NOT NULL DEFAULT 'Em orçamento',
    due_date         DATE,
    delivered_on     DATE,
    owner_id         BIGINT REFERENCES users(id),
    repeat_of_job_id BIGINT REFERENCES jobs(id),
    invoice_ref      TEXT,
    paid             BOOLEAN NOT NULL DEFAULT FALSE,
    notes            TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS job_items (
    id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    job_id           BIGINT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    position         INTEGER NOT NULL DEFAULT 0,
    description      TEXT NOT NULL,
    specs            TEXT,
    quantity         NUMERIC(12,2) NOT NULL DEFAULT 1,
    unit_price_cents BIGINT NOT NULL DEFAULT 0,
    vat_rate         NUMERIC(5,2) NOT NULL DEFAULT 0,
    category         TEXT NOT NULL DEFAULT 'outro'
);

CREATE TABLE IF NOT EXISTS tasks (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title         TEXT NOT NULL,
    description   TEXT,
    due_date      DATE,
    priority      INTEGER NOT NULL DEFAULT 2 CHECK (priority BETWEEN 1 AND 4),
    status        TEXT NOT NULL DEFAULT 'por fazer' CHECK (status IN ('por fazer','em curso','feito')),
    assignee_id   BIGINT REFERENCES users(id),
    job_id        BIGINT REFERENCES jobs(id) ON DELETE CASCADE,
    client_id     BIGINT REFERENCES clients(id) ON DELETE CASCADE,
    completed_at  DATE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Ficheiros: o ficheiro fica no armazenamento privado do Supabase; aqui guarda-se o caminho dele.
CREATE TABLE IF NOT EXISTS files (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    client_id     BIGINT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    job_id        BIGINT REFERENCES jobs(id) ON DELETE SET NULL,
    name          TEXT NOT NULL,
    kind          TEXT NOT NULL DEFAULT 'outro'
                  CHECK (kind IN ('briefing','arte final','prova','contrato','fatura','foto','video','outro')),
    storage_path  TEXT NOT NULL,
    version       INTEGER NOT NULL DEFAULT 1,
    approved      BOOLEAN NOT NULL DEFAULT FALSE,
    uploaded_by   BIGINT REFERENCES users(id),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE files DROP CONSTRAINT IF EXISTS files_kind_check;
ALTER TABLE files ADD CONSTRAINT files_kind_check
    CHECK (kind IN ('briefing','arte final','prova','contrato','fatura','foto','video','orçamento','outro'));

-- IVA por defeito 0 % (somos isentos); os valores já gravados não mudam.
ALTER TABLE catalog_items ALTER COLUMN vat_rate SET DEFAULT 0;
ALTER TABLE job_items ALTER COLUMN vat_rate SET DEFAULT 0;

-- Categoria por item (Design / Impressão / Mão de obra / Outro). Bases antigas: acrescenta a coluna.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'job_items' AND column_name = 'category') THEN
        ALTER TABLE job_items ADD COLUMN category TEXT NOT NULL DEFAULT 'outro';
        UPDATE job_items i SET category = CASE j.category
                WHEN 'impressao' THEN 'impressao' WHEN 'vinil de recorte' THEN 'impressao' WHEN 'textil dtf' THEN 'impressao'
                WHEN 'design' THEN 'design' WHEN 'mao de obra' THEN 'mao de obra' ELSE 'outro' END
        FROM jobs j WHERE j.id = i.job_id;
    END IF;
END $$;
ALTER TABLE job_items DROP CONSTRAINT IF EXISTS job_items_category_check;
ALTER TABLE job_items ADD CONSTRAINT job_items_category_check CHECK (category IN ('design','impressao','mao de obra','outro'));

-- Stand-by: o trabalho fica guardado (com o mesmo estado) mas sai das listas e dos números do Hoje.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS on_hold    BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS hold_since DATE;
-- Dia em que o orçamento foi feito (a validade de 7 dias úteis conta daqui).
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS quoted_on  DATE;

-- FASE 2 · pedidos e orçamentos por link: cada trabalho pode ter um link único (token) para o cliente
-- preencher o pedido (uma só vez) e depois ver/aprovar o orçamento.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS public_token           TEXT;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS request                JSONB;        -- respostas do cliente ao formulário
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS request_at             TIMESTAMPTZ;  -- quando o cliente enviou o pedido
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS link_opened_at         TIMESTAMPTZ;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS quote_opened_at        TIMESTAMPTZ;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS quote_read_seconds     INTEGER NOT NULL DEFAULT 0;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS quote_answer           TEXT;         -- aprovado | recusado
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS client_due_proposal    DATE;         -- prazo que o cliente prefere
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS quote_update_requested BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_public_token ON jobs(public_token) WHERE public_token IS NOT NULL;

-- Sino: avisos para a equipa.
CREATE TABLE IF NOT EXISTS notifications (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    kind        TEXT NOT NULL,
    job_id      BIGINT REFERENCES jobs(id) ON DELETE CASCADE,
    title       TEXT NOT NULL,
    body        TEXT,
    is_read     BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(is_read, created_at DESC);

-- FASE 1 · simplificação (repetível; em bases antigas faz a migração, em bases novas não faz nada):
--  · orçamentos por aceitar viram trabalhos («Em orçamento»; os recusados ficam «Cancelado»);
--  · todos os trabalhos passam a ter número 0001, 0002… por ordem de criação;
--  · o nome do trabalho passa para o início das Notas (menos o nome automático «Cliente — ORC-…»);
--  · provas, fases, prioridade, custos/fornecedores, orçamentos e avenças deixam de existir.
ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_status_check;
DO $$
BEGIN
    -- provas enviadas ao cliente passam ao estado «Em prova»
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'jobs' AND column_name = 'design_proof') THEN
        UPDATE jobs SET status = 'Em prova'
        WHERE (phase = 'design' AND status = 'Em criação' AND design_proof = 'Prova enviada')
           OR (phase = 'impressao' AND status = 'Em produção' AND print_proof = 'Apresentada ao cliente');
    END IF;

    -- orçamentos que ainda não são trabalhos
    IF to_regclass('public.quotes') IS NOT NULL THEN
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'jobs' AND column_name = 'title') THEN
            ALTER TABLE jobs ALTER COLUMN title DROP NOT NULL;
        END IF;
        INSERT INTO jobs (reference, client_id, category, status, quote_id, notes, quoted_on, created_at)
        SELECT 'Q' || q.id, q.client_id, 'outro', CASE q.status WHEN 'recusado' THEN 'Cancelado' ELSE 'Em orçamento' END,
               q.id, nullif(q.notes, ''), coalesce(q.issued_on, q.created_at::date), q.created_at
        FROM quotes q
        WHERE q.status <> 'aceite' AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.quote_id = q.id);
        INSERT INTO job_items (job_id, position, description, specs, quantity, unit_price_cents, vat_rate, category)
        SELECT j.id, l.position, l.description, l.specs, l.quantity, l.unit_price_cents, l.vat_rate, l.category
        FROM jobs j JOIN quote_lines l ON l.quote_id = j.quote_id
        WHERE j.reference LIKE 'Q%' ORDER BY j.id, l.position, l.id;
        -- ficheiros ligados a um orçamento passam para o trabalho
        UPDATE files f SET job_id = j.id FROM jobs j WHERE f.quote_id = j.quote_id AND f.job_id IS NULL;
    END IF;

    -- o nome antigo vai para as notas
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'jobs' AND column_name = 'title') THEN
        UPDATE jobs SET notes = CASE
                WHEN title IS NULL OR btrim(title) = '' OR title LIKE '% — ORC-%' THEN notes
                WHEN coalesce(btrim(notes), '') = '' THEN title
                ELSE title || E'\n' || notes END;
    END IF;

    -- orçamento: quando foi feito (trabalhos que ainda estão em orçamento)
    UPDATE jobs SET quoted_on = created_at::date WHERE quoted_on IS NULL AND status = 'Em orçamento';

    -- números de encomenda
    IF EXISTS (SELECT 1 FROM jobs WHERE reference !~ '^[0-9]{4}$') THEN
        UPDATE jobs j SET reference = lpad(x.n::text, 4, '0')
        FROM (SELECT id, row_number() OVER (ORDER BY created_at, (reference LIKE 'Q%'), id) AS n FROM jobs) x
        WHERE x.id = j.id;
    END IF;

    -- o que deixa de existir
    ALTER TABLE jobs DROP COLUMN IF EXISTS title;
    ALTER TABLE jobs DROP COLUMN IF EXISTS priority;
    ALTER TABLE jobs DROP COLUMN IF EXISTS phase;
    ALTER TABLE jobs DROP COLUMN IF EXISTS design_proof;
    ALTER TABLE jobs DROP COLUMN IF EXISTS print_proof;
    ALTER TABLE jobs DROP COLUMN IF EXISTS quote_id;
    ALTER TABLE job_items DROP COLUMN IF EXISTS unit_cost_cents;
    ALTER TABLE job_items DROP COLUMN IF EXISTS supplier_id;
    ALTER TABLE files DROP COLUMN IF EXISTS quote_id;
    ALTER TABLE tasks DROP COLUMN IF EXISTS retainer_id;
    DROP TABLE IF EXISTS quote_lines;
    DROP TABLE IF EXISTS quotes;
    DROP TABLE IF EXISTS retainers;
END $$;
ALTER TABLE jobs ADD CONSTRAINT jobs_status_check
    CHECK (status IN ('Pedido recebido','Em orçamento','Adjudicado','Em criação','Em prova','Em produção','Completo','Entregue','Cancelado'));


-- Agenda: reuniões, instalações, visitas, entregas... Datas/horas «flutuantes» (hora local de quem vê).
-- Rolos de papel/material para a Calculadora de grande formato.
-- Bases já criadas: acrescenta «email» às formas de chegada de um cliente.
ALTER TABLE clients DROP CONSTRAINT IF EXISTS clients_source_check;
ALTER TABLE clients ADD CONSTRAINT clients_source_check
    CHECK (source IN ('formulario','email','whatsapp','telefone','recomendacao','redes sociais','presencial','outro'));

CREATE TABLE IF NOT EXISTS rolls (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name        TEXT NOT NULL,
    width_m     NUMERIC(7,3) NOT NULL CHECK (width_m > 0),
    length_m    NUMERIC(9,2) NOT NULL CHECK (length_m > 0),
    price_cents BIGINT NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
    notes       TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO rolls (name, width_m, length_m, price_cents, notes)
SELECT * FROM (VALUES
    ('A0 · Papel 0,914 m × 30 m', 0.914, 30, 11000, 'Preço indicado pelo André.'),
    ('A1 · Papel 0,610 m × 30 m', 0.610, 30, 7341, 'ESTIMATIVA proporcional ao rolo A0: substituir pelo preço real.')
) v(name, width_m, length_m, price_cents, notes)
WHERE NOT EXISTS (SELECT 1 FROM rolls);

-- Rolos CAD de partida (uma só vez; depois edite-os ou apague-os à vontade na app).
INSERT INTO rolls (name, width_m, length_m, price_cents, notes)
SELECT * FROM (VALUES
    ('CAD · A0 · Papel 0,914 m × 30 m', 0.914, 30, 2000, 'Rolo para plantas/CAD (cerca de 20 €).'),
    ('CAD · A1 · Papel 0,610 m × 30 m', 0.610, 30, 1335, 'ESTIMATIVA proporcional ao rolo A0: substituir pelo preço real.')
) v(name, width_m, length_m, price_cents, notes)
WHERE NOT EXISTS (SELECT 1 FROM meta WHERE key = 'seed_cad_rolls');
INSERT INTO meta (key, value) VALUES ('seed_cad_rolls', '1') ON CONFLICT (key) DO NOTHING;

-- Rolos CAD (plantas) — criados só se ainda não existirem (por nome).
INSERT INTO rolls (name, width_m, length_m, price_cents, notes)
SELECT v.* FROM (VALUES
    ('CAD A0 · Papel 0,914 m × 30 m', 0.914, 30, 2000, 'Rolo de referência dos formatos A0 (preço indicado: cerca de 20 €).'),
    ('CAD A1 · Papel 0,610 m × 30 m', 0.610, 30, 1335, 'ESTIMATIVA proporcional ao rolo CAD A0: substituir pelo preço real. Rolo de referência de A1, A2 e A3.')
) v(name, width_m, length_m, price_cents, notes)
WHERE NOT EXISTS (SELECT 1 FROM rolls r WHERE r.name = v.name);

-- Vinil de recorte: cada vinil tem largura e custo por m².
CREATE TABLE IF NOT EXISTS vinyls (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name        TEXT NOT NULL,
    width_m     NUMERIC(7,3) NOT NULL CHECK (width_m > 0),
    cost_m2_cents BIGINT NOT NULL DEFAULT 0 CHECK (cost_m2_cents >= 0),
    notes       TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Fita de transferência: rolo com largura, comprimento e preço (o custo por m² calcula-se).
CREATE TABLE IF NOT EXISTS tapes (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name        TEXT NOT NULL,
    width_m     NUMERIC(7,3) NOT NULL CHECK (width_m > 0),
    length_m    NUMERIC(9,2) NOT NULL CHECK (length_m > 0),
    price_cents BIGINT NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
    notes       TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS events (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title        TEXT NOT NULL,
    kind         TEXT NOT NULL DEFAULT 'reuniao'
                 CHECK (kind IN ('reuniao','instalacao','visita','entrega','outro')),
    start_on     DATE NOT NULL,
    start_time   TIME,                       -- vazio = dia inteiro
    end_on       DATE,                       -- vazio = no mesmo dia
    end_time     TIME,
    location     TEXT,
    client_id    BIGINT REFERENCES clients(id) ON DELETE SET NULL,
    job_id       BIGINT REFERENCES jobs(id) ON DELETE SET NULL,
    assignee_id  BIGINT REFERENCES users(id),  -- vazio = toda a equipa
    notes        TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (end_on IS NULL OR end_on >= start_on)
);
CREATE INDEX IF NOT EXISTS idx_events_start ON events(start_on);

CREATE INDEX IF NOT EXISTS idx_jobs_status_due   ON jobs(status, due_date);
CREATE INDEX IF NOT EXISTS idx_jobs_client       ON jobs(client_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status_due  ON tasks(status, due_date);
CREATE INDEX IF NOT EXISTS idx_files_client      ON files(client_id);
CREATE INDEX IF NOT EXISTS idx_files_job         ON files(job_id);

INSERT INTO meta (key, value) VALUES ('schema_version', 'web-1') ON CONFLICT (key) DO NOTHING;


-- 2. DADOS INICIAIS (só se ainda não existirem) ----------------------------------------

INSERT INTO users (name)
SELECT n FROM (VALUES ('André'), ('Marina')) AS v(n)
WHERE NOT EXISTS (SELECT 1 FROM users);

-- Preços a 0 de propósito: ainda estão por definir. Editem no separador «Catálogo».
INSERT INTO catalog_items (name, category, unit, unit_price_cents, description)
SELECT v.name, v.category, v.unit, 0, 'Preço por definir'
FROM (VALUES
    ('Cartões de visita', 'impressao', 'un'),
    ('Folhetos / flyers', 'impressao', 'un'),
    ('Cartazes', 'impressao', 'un'),
    ('Menus', 'impressao', 'un'),
    ('Convites', 'impressao', 'un'),
    ('Autocolantes', 'impressao', 'un'),
    ('Livretes', 'impressao', 'un'),
    ('Personalização têxtil DTF', 'textil dtf', 'un'),
    ('Gestão de redes sociais (avença)', 'redes sociais', 'mês'),
    ('Sessão fotográfica', 'foto e video', 'h'),
    ('Produção de vídeo', 'foto e video', 'h'),
    ('Design / identidade visual', 'design', 'h')
) AS v(name, category, unit)
WHERE NOT EXISTS (SELECT 1 FROM catalog_items);

-- Autoriza quem já existe em Authentication → Users.
INSERT INTO team_members (email)
SELECT lower(u.email) FROM auth.users u WHERE u.email IS NOT NULL
ON CONFLICT DO NOTHING;


-- 3. FUNÇÕES ---------------------------------------------------------------------------
-- A app só fala com a base de dados através destas funções (e do armazenamento de ficheiros).

-- Está autenticado E na lista de pessoas autorizadas?
CREATE OR REPLACE FUNCTION wp_is_member() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (
        SELECT 1 FROM team_members m
        WHERE lower(m.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    );
$$;

-- Número de encomenda: 4 algarismos, só números (0001, 0002…). Mostra-se «#0001».
DROP FUNCTION IF EXISTS wp_next_number(text, text, text, date);
CREATE OR REPLACE FUNCTION wp_next_job_number() RETURNS text
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_n integer;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('jobs_reference'));
    SELECT coalesce(max(reference::integer), 0) + 1 INTO v_n FROM jobs WHERE reference ~ '^[0-9]{1,9}$';
    RETURN CASE WHEN v_n < 10000 THEN lpad(v_n::text, 4, '0') ELSE v_n::text END;
END $$;

-- Insere as linhas de um trabalho a partir de uma lista JSON.
DROP FUNCTION IF EXISTS wp_insert_lines(text, bigint, jsonb);
CREATE OR REPLACE FUNCTION wp_insert_job_items(p_job bigint, p_lines jsonb) RETURNS void
LANGUAGE sql SET search_path = public AS $$
    INSERT INTO job_items (job_id, position, description, specs, quantity, unit_price_cents, vat_rate, category)
    SELECT p_job, (e.ord - 1)::int, r.description, nullif(r.specs, ''), coalesce(r.quantity, 1),
           coalesce(r.unit_price_cents, 0), coalesce(r.vat_rate, 0), coalesce(r.category, 'outro')
    FROM jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) WITH ORDINALITY AS e(obj, ord),
         LATERAL jsonb_populate_record(null::job_items, e.obj) AS r;
$$;

-- ---- leitura --------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION wp_list_users() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT coalesce(jsonb_agg(to_jsonb(u) ORDER BY u.id), '[]'::jsonb) FROM users u WHERE u.active;
$$;

CREATE OR REPLACE FUNCTION wp_list_clients(p_search text DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY lower(x.name)), '[]'::jsonb)
    FROM (
        SELECT c.*,
               (SELECT count(*) FROM jobs j WHERE j.client_id = c.id AND j.status NOT IN ('Entregue', 'Cancelado')) AS open_jobs,
               (SELECT count(*) FROM jobs j WHERE j.client_id = c.id) AS total_jobs
        FROM clients c
        WHERE coalesce(btrim(p_search), '') = ''
           OR c.name ILIKE '%' || btrim(p_search) || '%' OR c.email ILIKE '%' || btrim(p_search) || '%'
           OR c.phone ILIKE '%' || btrim(p_search) || '%' OR c.tax_id ILIKE '%' || btrim(p_search) || '%'
    ) x;
$$;

-- Total com IVA de um trabalho (mesmo arredondamento da app)
CREATE OR REPLACE FUNCTION wp_job_gross(p_id bigint) RETURNS bigint
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT coalesce(sum(n.net + floor((n.net * round(i.vat_rate * 100) + 5000) / 10000)), 0)::bigint
    FROM job_items i,
         LATERAL (SELECT floor((round(i.quantity * 100) * i.unit_price_cents + 50) / 100)::bigint AS net) n
    WHERE i.job_id = p_id;
$$;

CREATE OR REPLACE FUNCTION wp_list_jobs(p_client bigint DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.due_date NULLS LAST, x.id DESC), '[]'::jsonb)
    FROM (
        SELECT j.*, c.name AS client_name, u.name AS owner_name,
               coalesce((SELECT sum(round(i.quantity * i.unit_price_cents)) FROM job_items i WHERE i.job_id = j.id), 0)::bigint AS net_cents,
               wp_job_gross(j.id) AS gross_cents,
               coalesce((SELECT jsonb_agg(DISTINCT i.category) FROM job_items i WHERE i.job_id = j.id), '[]'::jsonb) AS cats
        FROM jobs j JOIN clients c ON c.id = j.client_id LEFT JOIN users u ON u.id = j.owner_id
        WHERE p_client IS NULL OR j.client_id = p_client
    ) x;
$$;

DROP FUNCTION IF EXISTS wp_list_quotes(bigint);
DROP FUNCTION IF EXISTS wp_list_retainers(bigint);

CREATE OR REPLACE FUNCTION wp_list_catalog(p_active_only boolean DEFAULT false) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.category, c.name), '[]'::jsonb)
    FROM catalog_items c WHERE NOT p_active_only OR c.active;
$$;

DROP FUNCTION IF EXISTS wp_list_files(bigint, bigint);
DROP FUNCTION IF EXISTS wp_list_files(bigint, bigint, bigint);
CREATE OR REPLACE FUNCTION wp_list_files(p_client bigint DEFAULT NULL, p_job bigint DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC, x.id DESC), '[]'::jsonb)
    FROM (
        SELECT f.*, j.reference AS job_ref, u.name AS uploaded_by_name
        FROM files f LEFT JOIN jobs j ON j.id = f.job_id LEFT JOIN users u ON u.id = f.uploaded_by
        WHERE (p_client IS NULL OR f.client_id = p_client) AND (p_job IS NULL OR f.job_id = p_job)
    ) x;
$$;

CREATE OR REPLACE FUNCTION wp_list_tasks(p_assignee bigint DEFAULT NULL, p_show_done boolean DEFAULT false) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY (x.status = 'feito'), x.due_date NULLS LAST, x.priority DESC, x.id), '[]'::jsonb)
    FROM (
        SELECT t.*, u.name AS assignee_name, j.reference AS job_ref,
               coalesce(c.name, jc.name) AS client_name
        FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id LEFT JOIN jobs j ON j.id = t.job_id
             LEFT JOIN clients c ON c.id = t.client_id LEFT JOIN clients jc ON jc.id = j.client_id
        WHERE (p_assignee IS NULL OR t.assignee_id = p_assignee) AND (p_show_done OR t.status <> 'feito')
    ) x;
$$;

CREATE OR REPLACE FUNCTION wp_list_events(p_from date DEFAULT NULL, p_to date DEFAULT NULL,
                                          p_client bigint DEFAULT NULL, p_job bigint DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.start_on, x.start_time NULLS FIRST, x.id), '[]'::jsonb)
    FROM (
        SELECT e.*, c.name AS client_name, j.reference AS job_ref, u.name AS assignee_name
        FROM events e
             LEFT JOIN jobs j ON j.id = e.job_id
             LEFT JOIN clients c ON c.id = coalesce(e.client_id, j.client_id)
             LEFT JOIN users u ON u.id = e.assignee_id
        WHERE (p_from IS NULL OR coalesce(e.end_on, e.start_on) >= p_from)
          AND (p_to IS NULL OR e.start_on <= p_to)
          AND (p_client IS NULL OR c.id = p_client)
          AND (p_job IS NULL OR e.job_id = p_job)
    ) x;
$$;

CREATE OR REPLACE FUNCTION wp_client_overview(p_id bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE v_client jsonb;
BEGIN
    SELECT to_jsonb(c) INTO v_client FROM clients c WHERE c.id = p_id;
    IF v_client IS NULL THEN RAISE EXCEPTION 'Cliente % não existe', p_id; END IF;
    RETURN jsonb_build_object(
        'client', v_client,
        'contacts', (SELECT coalesce(jsonb_agg(to_jsonb(k) ORDER BY k.is_primary DESC, k.name), '[]'::jsonb) FROM contacts k WHERE k.client_id = p_id),
        'jobs', wp_list_jobs(p_id),
        'events', wp_list_events(NULL, NULL, p_id, NULL),
        'billed_net_cents', (SELECT coalesce(sum(round(i.quantity * i.unit_price_cents)), 0)::bigint
                             FROM jobs j JOIN job_items i ON i.job_id = j.id
                             WHERE j.client_id = p_id AND j.status = 'Entregue')
    );
END $$;

CREATE OR REPLACE FUNCTION wp_get_job(p_id bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE v_job jsonb;
BEGIN
    SELECT x INTO v_job FROM (
        SELECT to_jsonb(j) || jsonb_build_object(
            'client_name', c.name, 'client_email', c.email, 'client_phone', c.phone,
            'client_address', c.address, 'client_tax_id', c.tax_id,
            'repeat_ref', (SELECT r.reference FROM jobs r WHERE r.id = j.repeat_of_job_id)) AS x
        FROM jobs j JOIN clients c ON c.id = j.client_id WHERE j.id = p_id
    ) s;
    IF v_job IS NULL THEN RAISE EXCEPTION 'Trabalho % não existe', p_id; END IF;
    RETURN v_job || jsonb_build_object(
        'items', (SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.position, i.id), '[]'::jsonb) FROM job_items i WHERE i.job_id = p_id),
        'tasks', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY (t.status = 'feito'), t.due_date NULLS LAST, t.id), '[]'::jsonb)
                  FROM (SELECT t0.*, u.name AS assignee_name FROM tasks t0 LEFT JOIN users u ON u.id = t0.assignee_id
                        WHERE t0.job_id = p_id) t),
        'files', wp_list_files(NULL, p_id),
        'events', wp_list_events(NULL, NULL, NULL, p_id));
END $$;

DROP FUNCTION IF EXISTS wp_get_quote(bigint);

-- Ecrã «Hoje»: atrasos, próximos dias, contagem por estado e tarefas de quem está a usar a app.
CREATE OR REPLACE FUNCTION wp_home(p_today date, p_days integer DEFAULT 7, p_me bigint DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
    v_limit date := p_today + p_days;
    v_jobs jsonb;
    v_tasks jsonb;
BEGIN
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.due_date, x.id), '[]'::jsonb) INTO v_jobs
    FROM (SELECT j.*, c.name AS client_name FROM jobs j JOIN clients c ON c.id = j.client_id
          WHERE j.status NOT IN ('Entregue', 'Cancelado') AND NOT j.on_hold AND j.due_date IS NOT NULL AND j.due_date <= v_limit) x;
    SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.due_date, x.priority DESC), '[]'::jsonb) INTO v_tasks
    FROM (SELECT t.*, u.name AS assignee_name, j.reference AS job_ref, coalesce(c.name, jc.name) AS client_name
          FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id LEFT JOIN jobs j ON j.id = t.job_id
               LEFT JOIN clients c ON c.id = t.client_id LEFT JOIN clients jc ON jc.id = j.client_id
          WHERE t.status <> 'feito' AND t.due_date IS NOT NULL AND t.due_date <= v_limit) x;
    RETURN jsonb_build_object(
        'overdue_jobs', (SELECT coalesce(jsonb_agg(e), '[]'::jsonb) FROM jsonb_array_elements(v_jobs) e WHERE (e ->> 'due_date')::date < p_today),
        'due_jobs',     (SELECT coalesce(jsonb_agg(e), '[]'::jsonb) FROM jsonb_array_elements(v_jobs) e WHERE (e ->> 'due_date')::date >= p_today),
        'overdue_tasks',(SELECT coalesce(jsonb_agg(e), '[]'::jsonb) FROM jsonb_array_elements(v_tasks) e WHERE (e ->> 'due_date')::date < p_today),
        'due_tasks',    (SELECT coalesce(jsonb_agg(e), '[]'::jsonb) FROM jsonb_array_elements(v_tasks) e WHERE (e ->> 'due_date')::date >= p_today),
        'unpaid_jobs', (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.ready_on NULLS LAST, x.id), '[]'::jsonb)
                        FROM (SELECT j.*, c.name AS client_name, wp_job_gross(j.id) AS gross_cents
                              FROM jobs j JOIN clients c ON c.id = j.client_id
                              WHERE j.status IN ('Completo', 'Entregue') AND NOT j.paid) x),
        -- Faturado no mês: total (com IVA) dos trabalhos que passaram a Completo/Entregue neste mês.
        'month_billed_cents', coalesce((SELECT sum(wp_job_gross(j.id)) FROM jobs j
                              WHERE j.status IN ('Completo', 'Entregue') AND j.ready_on >= date_trunc('month', p_today)::date
                                AND j.ready_on < (date_trunc('month', p_today) + interval '1 month')::date), 0),
        'month_goal_cents', wp_goal_for(p_today),
        -- Mês anterior (para a faixa de comparação): total, até ao mesmo dia e objetivo desse mês.
        'prev_month', (date_trunc('month', p_today) - interval '1 month')::date,
        'prev_billed_cents', wp_billed((date_trunc('month', p_today) - interval '1 month')::date, date_trunc('month', p_today)::date),
        'prev_billed_same_day_cents', wp_billed((date_trunc('month', p_today) - interval '1 month')::date,
            least((date_trunc('month', p_today) - interval '1 month')::date + extract(day FROM p_today)::int, date_trunc('month', p_today)::date)),
        'prev_goal_cents', wp_goal_for((date_trunc('month', p_today) - interval '1 month')::date),
        -- Trabalhos que estão «Em prova» (à espera de resposta do cliente).
        'in_proof', (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.due_date NULLS LAST, x.id), '[]'::jsonb)
                     FROM (SELECT j.*, c.name AS client_name FROM jobs j JOIN clients c ON c.id = j.client_id
                           WHERE j.status = 'Em prova' AND NOT j.on_hold) x),
        'events', wp_list_events(p_today, v_limit, NULL, NULL),
        'counts', (SELECT jsonb_object_agg(s.st, (SELECT count(*) FROM jobs j WHERE j.status = s.st AND NOT j.on_hold))
                   FROM (VALUES ('Pedido recebido'), ('Em orçamento'), ('Adjudicado'), ('Em criação'), ('Em prova'), ('Em produção'), ('Completo'), ('Entregue')) AS s(st)),
        'mine', CASE WHEN p_me IS NULL THEN '[]'::jsonb ELSE wp_list_tasks(p_me, false) END);
END $$;

-- Cópia de segurança: todas as tabelas.
CREATE OR REPLACE FUNCTION wp_dump() RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE v_res jsonb := '{}'::jsonb; v_t text; v_rows jsonb;
BEGIN
    FOREACH v_t IN ARRAY ARRAY['users','clients','contacts','suppliers','catalog_items',
                               'jobs','job_items','tasks','files','events','rolls','vinyls','tapes'] LOOP
        EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id), ''[]''::jsonb) FROM %I t', v_t) INTO v_rows;
        v_res := v_res || jsonb_build_object(v_t, v_rows);
    END LOOP;
    RETURN v_res;
END $$;

-- ---- escrita --------------------------------------------------------------------------

-- Criar/atualizar uma linha de uma tabela simples. Só escreve as chaves que vierem no JSON.
CREATE OR REPLACE FUNCTION wp_upsert(p_table text, p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
    v_id bigint := nullif(p_data ->> 'id', '')::bigint;
    v_cols text[];
    v_list text;
    v_sets text;
    v_res jsonb;
BEGIN
    IF p_table NOT IN ('clients', 'contacts', 'suppliers', 'catalog_items', 'tasks', 'files', 'events', 'rolls', 'vinyls', 'tapes') THEN
        RAISE EXCEPTION 'Tabela não permitida: %', p_table;
    END IF;
    SELECT array_agg(c.column_name::text ORDER BY c.ordinal_position) INTO v_cols
    FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = p_table
      AND c.column_name NOT IN ('id', 'created_at') AND p_data ? c.column_name::text;
    IF v_cols IS NULL THEN RAISE EXCEPTION 'Sem dados para guardar'; END IF;

    IF v_id IS NULL THEN
        SELECT string_agg(format('%I', x), ', ') INTO v_list FROM unnest(v_cols) AS x;
        EXECUTE format('INSERT INTO %I (%s) SELECT %s FROM jsonb_populate_record(null::%I, $1) RETURNING to_jsonb(%I.*)',
                       p_table, v_list, v_list, p_table, p_table) INTO v_res USING p_data;
    ELSE
        SELECT string_agg(format('%I = r.%I', x, x), ', ') INTO v_sets FROM unnest(v_cols) AS x;
        EXECUTE format('UPDATE %I t SET %s FROM jsonb_populate_record(null::%I, $1) r WHERE t.id = $2 RETURNING to_jsonb(t.*)',
                       p_table, v_sets, p_table) INTO v_res USING p_data, v_id;
        IF v_res IS NULL THEN RAISE EXCEPTION 'O registo já não existe (foi apagado noutro dispositivo?)'; END IF;
    END IF;

    IF p_table = 'contacts' AND coalesce((v_res ->> 'is_primary')::boolean, false) THEN
        UPDATE contacts SET is_primary = false
        WHERE client_id = (v_res ->> 'client_id')::bigint AND id <> (v_res ->> 'id')::bigint;
    END IF;
    RETURN v_res;
END $$;

CREATE OR REPLACE FUNCTION wp_delete(p_table text, p_id bigint) RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    IF p_table NOT IN ('clients', 'contacts', 'tasks', 'events', 'catalog_items', 'rolls', 'vinyls', 'tapes') THEN
        RAISE EXCEPTION 'Tabela não permitida: %', p_table;
    END IF;
    EXECUTE format('DELETE FROM %I WHERE id = $1', p_table) USING p_id;
END $$;

-- Remove o registo de um ficheiro e diz se o ficheiro ainda é usado por outro registo.
CREATE OR REPLACE FUNCTION wp_delete_file(p_id bigint) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_path text; v_left bigint;
BEGIN
    DELETE FROM files WHERE id = p_id RETURNING storage_path INTO v_path;
    IF v_path IS NULL THEN RETURN jsonb_build_object('storage_path', NULL, 'remaining', 0); END IF;
    SELECT count(*) INTO v_left FROM files WHERE storage_path = v_path;
    RETURN jsonb_build_object('storage_path', v_path, 'remaining', v_left);
END $$;

CREATE OR REPLACE FUNCTION wp_complete_task(p_id bigint, p_today date) RETURNS void
LANGUAGE sql SET search_path = public AS $$
    UPDATE tasks SET status = 'feito', completed_at = p_today WHERE id = p_id;
$$;

CREATE OR REPLACE FUNCTION wp_reopen_task(p_id bigint) RETURNS void
LANGUAGE sql SET search_path = public AS $$
    UPDATE tasks SET status = 'por fazer', completed_at = NULL WHERE id = p_id;
$$;

DROP FUNCTION IF EXISTS wp_save_quote(jsonb, jsonb, date);
DROP FUNCTION IF EXISTS wp_set_quote_status(bigint, text);
DROP FUNCTION IF EXISTS wp_delete_quote(bigint);

-- Calculadora: lista de rolos e definições de custo (guardadas em meta, valores iniciais = folha de cálculo).
CREATE OR REPLACE FUNCTION wp_list_rolls() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.name), '[]'::jsonb) FROM rolls r;
$$;

CREATE OR REPLACE FUNCTION wp_get_calc() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT coalesce((SELECT value::jsonb FROM meta WHERE key = 'calc_settings'), '{}'::jsonb);
$$;

CREATE OR REPLACE FUNCTION wp_list_vinyls() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY v.name), '[]'::jsonb) FROM vinyls v;
$$;

CREATE OR REPLACE FUNCTION wp_list_tapes() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.name), '[]'::jsonb) FROM tapes t;
$$;

CREATE OR REPLACE FUNCTION wp_save_calc(p_data jsonb) RETURNS void
LANGUAGE sql SET search_path = public AS $$
    INSERT INTO meta (key, value) VALUES ('calc_settings', p_data::text)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
$$;

-- Apagar um trabalho. Os ficheiros ficam no cliente (só perdem a ligação ao trabalho); itens e tarefas do trabalho vão com ele.
DROP FUNCTION IF EXISTS wp_delete_job(bigint, boolean);
CREATE OR REPLACE FUNCTION wp_delete_job(p_id bigint) RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    UPDATE jobs SET repeat_of_job_id = NULL WHERE repeat_of_job_id = p_id;
    DELETE FROM jobs WHERE id = p_id;
END $$;

-- Apagar um cliente com tudo o que tem: trabalhos (contactos, tarefas, ficheiros e eventos seguem as regras das tabelas).
CREATE OR REPLACE FUNCTION wp_delete_client(p_id bigint) RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    UPDATE jobs SET repeat_of_job_id = NULL WHERE repeat_of_job_id IN (SELECT id FROM jobs WHERE client_id = p_id);
    DELETE FROM jobs WHERE client_id = p_id;
    DELETE FROM clients WHERE id = p_id;
END $$;

DROP FUNCTION IF EXISTS wp_accept_quote(bigint, text, text, date, bigint, integer, date);

-- Pagamento parcial + categoria «vinil de recorte» (repetível)
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS paid_amount_cents BIGINT NOT NULL DEFAULT 0;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS ready_on DATE;   -- dia em que o trabalho passou a «Completo» (para o alerta de cobrança)
UPDATE jobs SET ready_on = coalesce(delivered_on, created_at::date) WHERE status IN ('Completo', 'Entregue') AND ready_on IS NULL;
ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_category_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_category_check
    CHECK (category IN ('impressao','vinil de recorte','textil dtf','redes sociais','foto e video','design','mao de obra','outro'));
ALTER TABLE catalog_items DROP CONSTRAINT IF EXISTS catalog_items_category_check;
ALTER TABLE catalog_items ADD CONSTRAINT catalog_items_category_check
    CHECK (category IN ('impressao','vinil de recorte','textil dtf','redes sociais','foto e video','design','mao de obra','outro'));

DROP FUNCTION IF EXISTS wp_job_phase(bigint);

-- Total com IVA de uma linha (mesmo arredondamento da app)
CREATE OR REPLACE FUNCTION wp_item_gross(p_qty numeric, p_price bigint, p_vat numeric) RETURNS bigint
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
    SELECT (n.net + floor((n.net * round(p_vat * 100) + 5000) / 10000))::bigint
    FROM (SELECT floor((round(p_qty * 100) * p_price + 50) / 100)::bigint AS net) n;
$$;

-- Faturado entre duas datas (trabalhos que passaram a Completo/Entregue nesse intervalo; fim exclusivo).
CREATE OR REPLACE FUNCTION wp_billed(p_from date, p_to date) RETURNS bigint
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT coalesce(sum(wp_job_gross(j.id)), 0)::bigint FROM jobs j
    WHERE j.status IN ('Completo', 'Entregue') AND j.ready_on >= p_from AND j.ready_on < p_to;
$$;

-- Objetivo de um mês: o registo desse mês, ou o objetivo por defeito (2500 €).
CREATE OR REPLACE FUNCTION wp_goal_for(p_month date) RETURNS bigint
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT coalesce((SELECT value::bigint FROM meta WHERE key = 'goal:' || to_char(p_month, 'YYYY-MM')),
                    (SELECT value::bigint FROM meta WHERE key = 'monthly_goal_cents'), 250000);
$$;

-- Guarda o objetivo de um mês. Ao mudar o do mês corrente, os meses anteriores sem registo ficam fixados no valor antigo
-- e os meses seguintes passam a herdar o novo. Meses passados ou futuros editam-se só a si próprios.
DROP FUNCTION IF EXISTS wp_set_goal(bigint);
CREATE OR REPLACE FUNCTION wp_set_goal(p_cents bigint, p_month date, p_today date) RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
    v_m date := date_trunc('month', coalesce(p_month, p_today))::date;
    v_cur date := date_trunc('month', p_today)::date;
    v_old bigint := coalesce((SELECT value::bigint FROM meta WHERE key = 'monthly_goal_cents'), 250000);
    v_from date;
    v_k date;
BEGIN
    IF v_m = v_cur THEN
        v_from := least(coalesce((SELECT date_trunc('month', min(ready_on))::date FROM jobs WHERE ready_on IS NOT NULL), v_cur),
                        (v_cur - interval '11 months')::date);
        FOR v_k IN SELECT g::date FROM generate_series(v_from, (v_cur - interval '1 month')::date, interval '1 month') g LOOP
            INSERT INTO meta (key, value) VALUES ('goal:' || to_char(v_k, 'YYYY-MM'), v_old::text) ON CONFLICT (key) DO NOTHING;
        END LOOP;
        INSERT INTO meta (key, value) VALUES ('monthly_goal_cents', greatest(p_cents, 0)::text)
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
    END IF;
    INSERT INTO meta (key, value) VALUES ('goal:' || to_char(v_m, 'YYYY-MM'), greatest(p_cents, 0)::text)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
END $$;

DROP FUNCTION IF EXISTS wp_set_design_proof(bigint, text);
DROP FUNCTION IF EXISTS wp_start_print(bigint, text, bigint);
DROP FUNCTION IF EXISTS wp_set_print_proof(bigint, text);

-- Relatório mensal: resumo, comparação com o mês anterior, 12 meses, por categoria, maiores clientes e trabalhos faturados.
CREATE OR REPLACE FUNCTION wp_month_report(p_month date, p_today date) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
    v_m date := date_trunc('month', p_month)::date;
    v_next date := (date_trunc('month', p_month) + interval '1 month')::date;
    v_prev date := (date_trunc('month', p_month) - interval '1 month')::date;
    v_cur boolean := date_trunc('month', p_today)::date = v_m;
    v_billed bigint := wp_billed(v_m, v_next);
    v_count integer;
    v_pcount integer;
BEGIN
    SELECT count(*) INTO v_count FROM jobs j WHERE j.status IN ('Completo', 'Entregue') AND j.ready_on >= v_m AND j.ready_on < v_next;
    SELECT count(*) INTO v_pcount FROM jobs j WHERE j.status IN ('Completo', 'Entregue') AND j.ready_on >= v_prev AND j.ready_on < v_m;
    RETURN jsonb_build_object(
        'month', v_m, 'is_current', v_cur,
        'billed_cents', v_billed, 'goal_cents', wp_goal_for(v_m),
        'jobs_count', v_count, 'avg_cents', CASE WHEN v_count > 0 THEN round(v_billed::numeric / v_count) ELSE 0 END,
        'prev_month', v_prev, 'prev_billed_cents', wp_billed(v_prev, v_m), 'prev_goal_cents', wp_goal_for(v_prev),
        'prev_jobs_count', v_pcount, 'prev_avg_cents', CASE WHEN v_pcount > 0 THEN round(wp_billed(v_prev, v_m)::numeric / v_pcount) ELSE 0 END,
        'prev_same_day_cents', CASE WHEN v_cur THEN wp_billed(v_prev, least(v_prev + extract(day FROM p_today)::int, v_m)) ELSE NULL END,
        'series', (SELECT jsonb_agg(jsonb_build_object('month', g::date, 'billed_cents', wp_billed(g::date, (g + interval '1 month')::date),
                                                         'goal_cents', wp_goal_for(g::date)) ORDER BY g)
                   FROM generate_series((v_m - interval '11 months')::date, v_m, interval '1 month') g),
        'by_category', (SELECT coalesce(jsonb_agg(jsonb_build_object('category', x.category, 'gross_cents', x.gross) ORDER BY x.gross DESC), '[]'::jsonb)
                        FROM (SELECT i.category, sum(wp_item_gross(i.quantity, i.unit_price_cents, i.vat_rate))::bigint AS gross
                              FROM jobs j JOIN job_items i ON i.job_id = j.id
                              WHERE j.status IN ('Completo', 'Entregue') AND j.ready_on >= v_m AND j.ready_on < v_next
                              GROUP BY i.category) x),
        'top_clients', (SELECT coalesce(jsonb_agg(jsonb_build_object('client_id', x.client_id, 'name', x.name, 'gross_cents', x.gross, 'jobs', x.n) ORDER BY x.gross DESC), '[]'::jsonb)
                        FROM (SELECT c.id AS client_id, c.name, sum(wp_job_gross(j.id))::bigint AS gross, count(*) AS n
                              FROM jobs j JOIN clients c ON c.id = j.client_id
                              WHERE j.status IN ('Completo', 'Entregue') AND j.ready_on >= v_m AND j.ready_on < v_next
                              GROUP BY c.id, c.name ORDER BY sum(wp_job_gross(j.id)) DESC LIMIT 8) x),
        'jobs', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'reference', x.reference, 'client_name', x.name,
                                                               'ready_on', x.ready_on, 'gross_cents', x.gross, 'status', x.status, 'paid', x.paid) ORDER BY x.ready_on, x.id), '[]'::jsonb)
                 FROM (SELECT j.id, j.reference, c.name, j.ready_on, j.status, j.paid, wp_job_gross(j.id) AS gross
                       FROM jobs j JOIN clients c ON c.id = j.client_id
                       WHERE j.status IN ('Completo', 'Entregue') AND j.ready_on >= v_m AND j.ready_on < v_next) x));
END $$;

-- Telefones de clientes e contactos no formato «+351 912 345 678» (repetível: só mexe no que ainda não está assim).
CREATE OR REPLACE FUNCTION wp_fmt_phone(p text) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE d text; v_plus boolean;
BEGIN
    IF p IS NULL OR btrim(p) = '' THEN RETURN p; END IF;
    v_plus := btrim(p) LIKE '+%';
    d := regexp_replace(p, '\D', '', 'g');
    IF NOT v_plus AND d LIKE '00%' THEN v_plus := true; d := substr(d, 3); END IF;
    IF NOT v_plus THEN
        IF length(d) = 9 THEN d := '351' || d;
        ELSIF NOT (d LIKE '351%' AND length(d) = 12) THEN RETURN p; END IF;
    END IF;
    IF d LIKE '351%' AND length(d) = 12 THEN
        RETURN '+351 ' || substr(d, 4, 3) || ' ' || substr(d, 7, 3) || ' ' || substr(d, 10, 3);
    END IF;
    RETURN p;   -- números estrangeiros ficam como estão
END $$;
UPDATE clients  SET phone = wp_fmt_phone(phone) WHERE phone IS NOT NULL AND phone IS DISTINCT FROM wp_fmt_phone(phone);
UPDATE contacts SET phone = wp_fmt_phone(phone) WHERE phone IS NOT NULL AND phone IS DISTINCT FROM wp_fmt_phone(phone);

-- Tabela de preços de Design Gráfico (preços sem IVA). Só acrescenta o que ainda não existe.
INSERT INTO catalog_items (name, category, unit, unit_price_cents, vat_rate, description)
SELECT v.name, 'design', 'un', v.cents, 0, 'Design Gráfico · preço sem IVA'
FROM (VALUES
    ('Design Gráfico - Cartão de Visita', 3000),
    ('Design Gráfico - Preçário', 3500),
    ('Design Gráfico - Folheto / Flyer', 4500),
    ('Design Gráfico - Menu', 6500),
    ('Design Gráfico - Logotipo', 9000),
    ('Design Gráfico - Revisão', 1500),
    ('Design Gráfico - Redesign', 4000)
) AS v(name, cents)
WHERE NOT EXISTS (SELECT 1 FROM catalog_items c WHERE lower(c.name) = lower(v.name));

DROP FUNCTION IF EXISTS wp_save_job(jsonb, jsonb, date);
CREATE OR REPLACE FUNCTION wp_save_job(p_data jsonb, p_items jsonb, p_today date) RETURNS bigint
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_id bigint := nullif(p_data ->> 'id', '')::bigint;
BEGIN
    IF v_id IS NULL THEN
        INSERT INTO jobs (reference, client_id, category, due_date, owner_id, invoice_ref, paid, paid_amount_cents, notes, quoted_on)
        VALUES (wp_next_job_number(), (p_data ->> 'client_id')::bigint,
                coalesce(p_data ->> 'category', 'outro'),
                (p_data ->> 'due_date')::date, nullif(p_data ->> 'owner_id', '')::bigint,
                nullif(p_data ->> 'invoice_ref', ''), coalesce((p_data ->> 'paid')::boolean, false),
                coalesce((p_data ->> 'paid_amount_cents')::bigint, 0), nullif(p_data ->> 'notes', ''), p_today)
        RETURNING id INTO v_id;
    ELSE
        PERFORM 1 FROM jobs WHERE id = v_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Trabalho % não existe', v_id; END IF;
        UPDATE jobs SET category = coalesce(p_data ->> 'category', category), due_date = (p_data ->> 'due_date')::date,
               owner_id = nullif(p_data ->> 'owner_id', '')::bigint,
               invoice_ref = CASE WHEN p_data ? 'invoice_ref' THEN nullif(p_data ->> 'invoice_ref', '') ELSE invoice_ref END,
               paid = coalesce((p_data ->> 'paid')::boolean, false),
               paid_amount_cents = coalesce((p_data ->> 'paid_amount_cents')::bigint, 0), notes = nullif(p_data ->> 'notes', '')
        WHERE id = v_id;
        DELETE FROM job_items WHERE job_id = v_id;
    END IF;
    PERFORM wp_insert_job_items(v_id, p_items);
    RETURN v_id;
END $$;

-- Stand-by: p_hold = true põe o trabalho em pausa; false retoma-o no mesmo estado em que estava.
CREATE OR REPLACE FUNCTION wp_set_hold(p_id bigint, p_hold boolean, p_today date) RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_status text;
BEGIN
    SELECT status INTO v_status FROM jobs WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Trabalho % não existe', p_id; END IF;
    IF p_hold AND v_status IN ('Completo', 'Entregue', 'Cancelado') THEN
        RAISE EXCEPTION 'Um trabalho completo, entregue ou cancelado não pode ficar em stand-by.'; END IF;
    UPDATE jobs SET on_hold = p_hold, hold_since = CASE WHEN p_hold THEN p_today ELSE NULL END WHERE id = p_id;
END $$;

-- Estados: Pedido recebido → Em orçamento → Adjudicado → (Em criação) → (Em prova) → (Em produção) → Completo → Entregue.
--  · «Em criação» só existe se o trabalho tem uma linha de Design; «Em produção» só se tem alguma linha que não seja Design;
--  · «Em prova» pode saltar-se; anda-se sempre UM passo; «Cancelado» a partir de qualquer estado menos Entregue
--    (e um cancelado só volta a «Em orçamento»).
DROP FUNCTION IF EXISTS wp_set_job_status(bigint, text, date);
CREATE OR REPLACE FUNCTION wp_set_job_status(p_id bigint, p_status text, p_today date, p_sender text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
    v_cur text; v_hold boolean;
    v_n integer; v_design boolean; v_other boolean;
    v_full text[]; v_core text[]; v_a integer; v_b integer; v_ok boolean; v_due date; v_prod timestamptz; v_ready timestamptz;
BEGIN
    SELECT status, on_hold INTO v_cur, v_hold FROM jobs WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Trabalho % não existe', p_id; END IF;
    IF v_hold THEN RAISE EXCEPTION 'O trabalho está em stand-by: retome-o primeiro.'; END IF;
    IF p_status NOT IN ('Pedido recebido','Em orçamento','Adjudicado','Em criação','Em prova','Em produção','Completo','Entregue','Cancelado') THEN
        RAISE EXCEPTION 'Estado inválido: %', p_status; END IF;
    IF p_status = v_cur THEN RETURN; END IF;

    IF p_status = 'Cancelado' THEN
        IF v_cur = 'Entregue' THEN RAISE EXCEPTION 'Um trabalho entregue não pode ser cancelado.'; END IF;
    ELSIF v_cur = 'Cancelado' THEN
        IF p_status <> 'Em orçamento' THEN RAISE EXCEPTION 'Um trabalho cancelado só pode voltar a «Em orçamento».'; END IF;
    ELSE
        SELECT count(*), coalesce(bool_or(category = 'design'), false), coalesce(bool_or(category <> 'design'), false)
          INTO v_n, v_design, v_other FROM job_items WHERE job_id = p_id;
        IF v_n = 0 THEN v_other := true; END IF;
        v_full := ARRAY['Pedido recebido', 'Em orçamento', 'Adjudicado']
                  || CASE WHEN v_design OR v_cur = 'Em criação' THEN ARRAY['Em criação'] ELSE ARRAY[]::text[] END
                  || ARRAY['Em prova']
                  || CASE WHEN v_other OR v_cur = 'Em produção' THEN ARRAY['Em produção'] ELSE ARRAY[]::text[] END
                  || ARRAY['Completo', 'Entregue'];
        v_core := array_remove(v_full, 'Em prova');
        v_a := array_position(v_full, v_cur); v_b := array_position(v_full, p_status);
        IF v_b IS NULL THEN RAISE EXCEPTION 'Estado inválido para este trabalho: %', p_status; END IF;
        v_ok := abs(v_b - v_a) = 1;
        IF NOT v_ok AND v_cur <> 'Em prova' AND p_status <> 'Em prova' THEN
            v_ok := abs(array_position(v_core, p_status) - array_position(v_core, v_cur)) = 1;
        END IF;
        IF NOT v_ok THEN RAISE EXCEPTION 'Não é possível passar de «%» para «%»', v_cur, p_status; END IF;
    END IF;

    UPDATE jobs SET status = p_status, delivered_on = CASE WHEN p_status = 'Entregue' THEN p_today ELSE NULL END,
           ready_on = CASE WHEN p_status IN ('Completo', 'Entregue') THEN coalesce(ready_on, p_today) ELSE NULL END,
           quoted_on = CASE WHEN p_status = 'Em orçamento' AND (v_cur = 'Cancelado' OR quoted_on IS NULL) THEN p_today ELSE quoted_on END
    WHERE id = p_id;

    -- Fase 3: avisos automáticos ao cliente (uma só vez cada) e limpeza das entregas
    SELECT due_date, production_notified_at, ready_notified_at INTO v_due, v_prod, v_ready FROM jobs WHERE id = p_id;
    IF p_status = 'Em produção' AND v_prod IS NULL THEN
        PERFORM wp_job_email(p_id, 'producao', p_sender);
        UPDATE jobs SET production_notified_at = now() WHERE id = p_id;
    ELSIF p_status = 'Completo' AND v_ready IS NULL AND (v_due IS NULL OR v_due > p_today + 1) THEN
        PERFORM wp_job_email(p_id, 'pronto', p_sender);   -- prazo próximo/sem prazo: a equipa propõe a data (ver wp_delivery_propose)
        UPDATE jobs SET ready_notified_at = now() WHERE id = p_id;
    ELSIF p_status = 'Entregue' THEN
        DELETE FROM events WHERE delivery_id IN (SELECT id FROM deliveries WHERE job_id = p_id AND status IN ('pending','proposed'));
        UPDATE deliveries SET status = CASE WHEN status = 'confirmed' THEN 'done' ELSE 'cancelled' END, updated_at = now()
         WHERE job_id = p_id AND status IN ('pending','confirmed','proposed');
    ELSIF p_status IN ('Cancelado','Em orçamento') THEN
        PERFORM wp_drop_deliveries(p_id);
    END IF;
END $$;

-- Marcar como pago (botão rápido)
CREATE OR REPLACE FUNCTION wp_mark_job_paid(p_id bigint) RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    UPDATE jobs SET paid = TRUE, paid_amount_cents = 0 WHERE id = p_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Trabalho % não existe', p_id; END IF;
END $$;

-- Repetir: novo trabalho «Em orçamento» com os mesmos itens e a arte final aprovada.
DROP FUNCTION IF EXISTS wp_duplicate_job(bigint, text, date, date);
CREATE OR REPLACE FUNCTION wp_duplicate_job(p_id bigint, p_due date, p_today date) RETURNS bigint
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_src jobs; v_new bigint;
BEGIN
    SELECT * INTO v_src FROM jobs WHERE id = p_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Trabalho % não existe', p_id; END IF;
    INSERT INTO jobs (reference, client_id, category, owner_id, due_date, notes, repeat_of_job_id, quoted_on)
    VALUES (wp_next_job_number(), v_src.client_id, v_src.category, v_src.owner_id, p_due, v_src.notes, p_id, p_today)
    RETURNING id INTO v_new;
    INSERT INTO job_items (job_id, position, description, specs, quantity, unit_price_cents, vat_rate, category)
    SELECT v_new, i.position, i.description, i.specs, i.quantity, i.unit_price_cents, i.vat_rate, i.category
    FROM job_items i WHERE i.job_id = p_id ORDER BY i.position, i.id;
    INSERT INTO files (client_id, job_id, name, kind, storage_path, version, approved, uploaded_by)
    SELECT f.client_id, v_new, f.name, f.kind, f.storage_path, f.version, true, f.uploaded_by
    FROM files f WHERE f.job_id = p_id AND f.approved AND f.kind = 'arte final';
    RETURN v_new;
END $$;


-- ======= FASE 2 · funções =======

-- Dias úteis (sem fins de semana nem feriados nacionais), igual ao da app.
CREATE OR REPLACE FUNCTION wp_easter(p_year integer) RETURNS date
LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE a int; b int; c int; d int; e int; f int; g int; hh int; i int; k int; l int; m int; mon int; dd int;
BEGIN
    a := p_year % 19; b := p_year / 100; c := p_year % 100; d := b / 4; e := b % 4; f := (b + 8) / 25; g := (b - f + 1) / 3;
    hh := (19 * a + b - d - g + 15) % 30; i := c / 4; k := c % 4; l := (32 + 2 * e + 2 * i - hh - k) % 7;
    m := (a + 11 * hh + 22 * l) / 451; mon := (hh + l - 7 * m + 114) / 31; dd := ((hh + l - 7 * m + 114) % 31) + 1;
    RETURN make_date(p_year, mon, dd);
END $$;

CREATE OR REPLACE FUNCTION wp_is_business_day(p_day date) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE y int := extract(year FROM p_day)::int; e date := wp_easter(y);
BEGIN
    IF extract(isodow FROM p_day) IN (6, 7) THEN RETURN false; END IF;
    IF to_char(p_day, 'MM-DD') IN ('01-01', '04-25', '05-01', '06-10', '08-15', '10-05', '11-01', '12-01', '12-08', '12-25') THEN RETURN false; END IF;
    IF p_day IN (e - 2, e, e + 60) THEN RETURN false; END IF;
    RETURN true;
END $$;

CREATE OR REPLACE FUNCTION wp_add_business_days(p_day date, p_n integer) RETURNS date
LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE d date := p_day; left_n int := p_n;
BEGIN
    WHILE left_n > 0 LOOP
        d := d + 1;
        IF wp_is_business_day(d) THEN left_n := left_n - 1; END IF;
    END LOOP;
    RETURN d;
END $$;

CREATE OR REPLACE FUNCTION wp_new_token() RETURNS text
LANGUAGE sql VOLATILE SET search_path = public AS $$
    SELECT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
$$;

-- Equipa: cria um pedido para enviar ao cliente (cliente existente ou novo só com o nome).
DROP FUNCTION IF EXISTS wp_new_request(bigint, text, date);
CREATE OR REPLACE FUNCTION wp_new_request(p_client bigint, p_new_name text, p_new_email text, p_today date) RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_client bigint := p_client; v_id bigint; v_ref text; v_token text;
BEGIN
    IF v_client IS NULL THEN
        IF coalesce(btrim(p_new_name), '') = '' THEN RAISE EXCEPTION 'Indique o cliente.'; END IF;
        IF coalesce(btrim(p_new_email), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'Indique um email válido para o cliente novo.'; END IF;
        INSERT INTO clients (name, email, status) VALUES (btrim(p_new_name), btrim(p_new_email), 'lead') RETURNING id INTO v_client;
    END IF;
    v_token := wp_new_token();
    INSERT INTO jobs (reference, client_id, category, status, public_token)
    VALUES (wp_next_job_number(), v_client, 'outro', 'Pedido recebido', v_token) RETURNING id, reference INTO v_id, v_ref;
    RETURN jsonb_build_object('id', v_id, 'reference', v_ref, 'token', v_token);
END $$;

-- Equipa: garante que um trabalho tem link (para enviar o orçamento).
CREATE OR REPLACE FUNCTION wp_ensure_token(p_id bigint) RETURNS text
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_token text;
BEGIN
    UPDATE jobs SET public_token = coalesce(public_token, wp_new_token()) WHERE id = p_id RETURNING public_token INTO v_token;
    IF v_token IS NULL THEN RAISE EXCEPTION 'Trabalho % não existe', p_id; END IF;
    RETURN v_token;
END $$;

-- Equipa: aplica o pedido preenchido ao trabalho (contactos, notas, linhas por preencher, ficheiros) e passa a «Em orçamento».
CREATE OR REPLACE FUNCTION wp_apply_request(p_id bigint, p_today date) RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
    j jobs; r jsonb; c jsonb; v_cat text; v_label text; v_pos int := 0; v_notes text := ''; v_has_design boolean := false; f jsonb; v_phone text;
BEGIN
    SELECT * INTO j FROM jobs WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Trabalho % não existe', p_id; END IF;
    IF j.request IS NULL THEN RAISE EXCEPTION 'O cliente ainda não enviou o pedido.'; END IF;
    r := j.request;
    v_phone := wp_fmt_phone(nullif(r ->> 'phone', ''));
    UPDATE clients SET email = coalesce(nullif(email, ''), nullif(r ->> 'email', '')), phone = coalesce(nullif(phone, ''), v_phone)
    WHERE id = j.client_id;
    IF coalesce(r ->> 'name', '') <> '' AND NOT EXISTS (SELECT 1 FROM contacts k WHERE k.client_id = j.client_id AND lower(coalesce(k.email, '')) = lower(coalesce(r ->> 'email', ''))) THEN
        INSERT INTO contacts (client_id, name, email, phone, is_primary)
        VALUES (j.client_id, r ->> 'name', nullif(r ->> 'email', ''), v_phone, NOT EXISTS (SELECT 1 FROM contacts k WHERE k.client_id = j.client_id AND k.is_primary));
    END IF;
    DELETE FROM job_items WHERE job_id = p_id;
    FOR c IN SELECT * FROM jsonb_array_elements(coalesce(r -> 'cats', '[]'::jsonb)) LOOP
        v_label := c ->> 'label';
        v_cat := CASE c ->> 'key' WHEN 'design' THEN 'design' WHEN 'foto' THEN 'outro' WHEN 'redes' THEN 'outro' WHEN 'outro' THEN 'outro' ELSE 'impressao' END;
        IF v_cat = 'design' THEN v_has_design := true; END IF;
        INSERT INTO job_items (job_id, position, description, specs, quantity, unit_price_cents, vat_rate, category)
        VALUES (p_id, v_pos, v_label,
                nullif(concat_ws(' · ', nullif(c ->> 'format', ''), nullif(c ->> 'size', '')), ''),
                CASE WHEN (c ->> 'qty') ~ '^[0-9]{1,7}([.][0-9]+)?$' THEN (c ->> 'qty')::numeric ELSE 1 END, 0, 0, v_cat);
        v_pos := v_pos + 1;
    END LOOP;
    IF coalesce(r ->> 'art', '') = 'design' AND NOT v_has_design THEN
        INSERT INTO job_items (job_id, position, description, quantity, unit_price_cents, vat_rate, category) VALUES (p_id, v_pos, 'Design gráfico', 1, 0, 0, 'design');
    END IF;
    v_notes := 'Pedido do cliente: ' || coalesce(nullif(r ->> 'details', ''), '(sem detalhes)') ||
               CASE WHEN coalesce(r ->> 'art', '') = 'design' THEN E'\nPrecisa de design.' WHEN coalesce(r ->> 'art', '') = 'tenho' THEN E'\nTem arte final.' ELSE '' END ||
               CASE WHEN coalesce(r ->> 'whatsapp', 'false') = 'true' THEN E'\nTem WhatsApp.' ELSE '' END;
    FOR f IN SELECT * FROM jsonb_array_elements(coalesce(r -> 'files', '[]'::jsonb)) LOOP
        IF NOT EXISTS (SELECT 1 FROM files WHERE storage_path = f ->> 'path' AND job_id = p_id) THEN
            INSERT INTO files (client_id, job_id, name, kind, storage_path, version, approved)
            VALUES (j.client_id, p_id, f ->> 'name', CASE WHEN r ->> 'art' = 'tenho' THEN 'arte final' ELSE 'briefing' END, f ->> 'path', 1, false);
        END IF;
    END LOOP;
    UPDATE jobs SET status = 'Em orçamento', quoted_on = p_today,
           due_date = coalesce(due_date, nullif(r ->> 'due_date', '')::date),
           notes = CASE WHEN coalesce(btrim(notes), '') = '' THEN v_notes ELSE v_notes || E'\n\n' || notes END
    WHERE id = p_id;
END $$;

-- Equipa: renovar a validade de um orçamento (o cliente pediu atualização).
CREATE OR REPLACE FUNCTION wp_renew_quote(p_id bigint, p_today date) RETURNS void
LANGUAGE sql SET search_path = public AS $$
    UPDATE jobs SET quoted_on = p_today, quote_update_requested = false WHERE id = p_id;
$$;

-- Sino
CREATE OR REPLACE FUNCTION wp_list_notifications() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT jsonb_build_object(
        'unread', (SELECT count(*) FROM notifications WHERE NOT is_read),
        'items', (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC, x.id DESC), '[]'::jsonb)
                  FROM (SELECT n.*, j.reference FROM notifications n LEFT JOIN jobs j ON j.id = n.job_id
                        ORDER BY n.created_at DESC, n.id DESC LIMIT 40) x));
$$;
CREATE OR REPLACE FUNCTION wp_read_notifications() RETURNS void
LANGUAGE sql SET search_path = public AS $$
    UPDATE notifications SET is_read = true WHERE NOT is_read;
$$;

-- Apagar notificações do sino: uma (p_id) ou todas (sem p_id).
CREATE OR REPLACE FUNCTION wp_delete_notifications(p_id bigint DEFAULT NULL) RETURNS void
LANGUAGE sql SET search_path = public AS $$
    DELETE FROM notifications WHERE p_id IS NULL OR id = p_id;
$$;

-- Definições privadas da app (endereço da função de email, segredo, endereço da app). Sem acesso para o público.
CREATE TABLE IF NOT EXISTS app_settings (key text PRIMARY KEY, value text NOT NULL);

-- Regista a notificação (sino) e, nos avisos importantes, pede o envio de email a info@ (se estiver configurado).
-- O email nunca bloqueia nada: qualquer falha é ignorada.
CREATE OR REPLACE FUNCTION wp_notify(p_kind text, p_job bigint, p_title text, p_body text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_url text; v_sec text; v_app text;
BEGIN
    INSERT INTO notifications (kind, job_id, title, body) VALUES (p_kind, p_job, p_title, p_body);
    IF p_kind IN ('pedido', 'orcamento_aprovado', 'orcamento_recusado', 'orcamento_atualizar', 'entrega_pedida', 'entrega_reagendada', 'entrega_cancelada', 'entrega_confirmada', 'entrega_contactar') THEN
        BEGIN
            SELECT value INTO v_url FROM app_settings WHERE key = 'email_fn_url';
            SELECT value INTO v_sec FROM app_settings WHERE key = 'email_secret';
            SELECT value INTO v_app FROM app_settings WHERE key = 'app_url';
            IF v_url IS NOT NULL AND v_sec IS NOT NULL THEN
                EXECUTE 'SELECT net.http_post(url := $1, headers := $2, body := $3)'
                USING v_url, jsonb_build_object('Content-Type', 'application/json', 'x-wp-secret', v_sec),
                      jsonb_build_object('mode', 'internal', 'title', p_title, 'body', coalesce(p_body, ''), 'link', coalesce(v_app, ''));
            END IF;
        EXCEPTION WHEN OTHERS THEN NULL;
        END;
    END IF;
END $$;

-- ---- funções PÚBLICAS (chamadas sem sessão, pelas páginas pedido.html e orcamento.html) ----
-- Só mostram/alteram o trabalho a que o token pertence. SECURITY DEFINER: correm com permissões do dono.

CREATE OR REPLACE FUNCTION wp_public_request(p_token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j jobs; c text; v_has boolean;
BEGIN
    SELECT * INTO j FROM jobs WHERE public_token = p_token AND length(p_token) >= 32;
    IF NOT FOUND THEN RETURN jsonb_build_object('state', 'invalid'); END IF;
    SELECT name, coalesce(btrim(email), '') <> '' INTO c, v_has FROM clients WHERE id = j.client_id;
    IF j.link_opened_at IS NULL THEN
        UPDATE jobs SET link_opened_at = now() WHERE id = j.id;
        PERFORM wp_notify('link_aberto', j.id, 'Link aberto · #' || j.reference || ' ' || c);
    END IF;
    RETURN jsonb_build_object('state', CASE WHEN j.request_at IS NOT NULL THEN 'submitted' WHEN j.status <> 'Pedido recebido' THEN 'closed' ELSE 'open' END,
                              'reference', j.reference, 'client_name', c, 'has_email', coalesce(v_has, false));
END $$;

CREATE OR REPLACE FUNCTION wp_public_submit(p_token text, p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j jobs; c text; v_email text; v_files jsonb := '[]'::jsonb; f jsonb; n int := 0;
BEGIN
    SELECT * INTO j FROM jobs WHERE public_token = p_token AND length(p_token) >= 32 FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Link inválido.'; END IF;
    IF j.request_at IS NOT NULL OR j.status <> 'Pedido recebido' THEN RAISE EXCEPTION 'Este pedido já foi enviado.'; END IF;
    SELECT coalesce(nullif(btrim(p_data ->> 'email'), ''), nullif(btrim(email), '')) INTO v_email FROM clients WHERE id = j.client_id;
    IF coalesce(v_email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'Indica um email válido.'; END IF;
    IF length(regexp_replace(coalesce(p_data ->> 'phone', ''), '\D', '', 'g')) < 9 THEN RAISE EXCEPTION 'Indica um telemóvel válido.'; END IF;
    IF btrim(coalesce(p_data ->> 'details', '')) = '' AND jsonb_array_length(coalesce(p_data -> 'files', '[]'::jsonb)) = 0 THEN RAISE EXCEPTION 'Escreve nos detalhes do pedido o que pretendes.'; END IF;
    FOR f IN SELECT * FROM jsonb_array_elements(coalesce(p_data -> 'files', '[]'::jsonb)) LOOP
        n := n + 1;
        IF n > 8 THEN EXIT; END IF;
        IF (f ->> 'path') LIKE 'pedidos/' || p_token || '/%' THEN
            v_files := v_files || jsonb_build_array(jsonb_build_object('path', f ->> 'path', 'name', left(f ->> 'name', 200)));
        END IF;
    END LOOP;
    UPDATE jobs SET request_at = now(),
        request = jsonb_build_object('name', left(p_data ->> 'name', 200), 'email', left(v_email, 200), 'phone', left(p_data ->> 'phone', 40),
                                     'whatsapp', coalesce((p_data ->> 'whatsapp')::boolean, false), 'cats', coalesce(p_data -> 'cats', '[]'::jsonb),
                                     'details', left(p_data ->> 'details', 4000), 'due_date', nullif(p_data ->> 'due_date', ''),
                                     'art', p_data ->> 'art', 'files', v_files)
    WHERE id = j.id;
    SELECT name INTO c FROM clients WHERE id = j.client_id;
    PERFORM wp_notify('pedido', j.id, 'Novo pedido · #' || j.reference || ' ' || c, 'O cliente preencheu o pedido.' || E'\n' || coalesce(nullif(p_data ->> 'name', ''), c) || ' · ' || v_email || ' · ' || (p_data ->> 'phone') || CASE WHEN nullif(p_data ->> 'due_date', '') IS NOT NULL THEN E'\nPrazo pretendido: ' || to_char((p_data ->> 'due_date')::date, 'DD/MM/YYYY') ELSE '' END);
    RETURN jsonb_build_object('ok', true, 'reference', j.reference);
END $$;

CREATE OR REPLACE FUNCTION wp_public_quote(p_token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j jobs; c text; v_today date := (now() AT TIME ZONE 'Europe/Lisbon')::date; v_valid date; v_state text;
BEGIN
    SELECT * INTO j FROM jobs WHERE public_token = p_token AND length(p_token) >= 32;
    IF NOT FOUND THEN RETURN jsonb_build_object('state', 'invalid'); END IF;
    SELECT name INTO c FROM clients WHERE id = j.client_id;
    v_state := CASE WHEN j.status = 'Em orçamento' THEN 'open'
                    WHEN j.quote_answer = 'recusado' OR j.status = 'Cancelado' THEN 'declined'
                    WHEN j.status IN ('Pedido recebido') THEN 'pending'
                    ELSE 'approved' END;
    IF v_state <> 'open' THEN
        RETURN jsonb_build_object('state', v_state, 'reference', j.reference, 'client_name', c, 'update_requested', j.quote_update_requested);
    END IF;
    v_valid := wp_add_business_days(coalesce(j.quoted_on, v_today), 7);
    IF j.quote_opened_at IS NULL THEN
        UPDATE jobs SET quote_opened_at = now() WHERE id = j.id;
        PERFORM wp_notify('orcamento_aberto', j.id, 'Orçamento aberto · #' || j.reference || ' ' || c);
    END IF;
    RETURN jsonb_build_object('state', 'open', 'reference', j.reference, 'client_name', c,
        'quoted_on', j.quoted_on, 'valid_until', v_valid, 'expired', v_today > v_valid, 'due_date', j.due_date,
        'update_requested', j.quote_update_requested,
        'lines', (SELECT coalesce(jsonb_agg(jsonb_build_object('description', i.description, 'specs', i.specs, 'quantity', i.quantity,
                       'unit_price_cents', i.unit_price_cents, 'vat_rate', i.vat_rate) ORDER BY i.position, i.id), '[]'::jsonb)
                  FROM job_items i WHERE i.job_id = j.id));
END $$;

-- Tempo de leitura (a página avisa de tempos a tempos enquanto está aberta).
CREATE OR REPLACE FUNCTION wp_public_ping(p_token text, p_seconds integer) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
    UPDATE jobs SET quote_read_seconds = greatest(quote_read_seconds, least(coalesce(p_seconds, 0), 7200))
    WHERE public_token = p_token AND length(p_token) >= 32 AND status = 'Em orçamento';
$$;

CREATE OR REPLACE FUNCTION wp_public_answer(p_token text, p_action text, p_due date DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j jobs; c text; v_today date := (now() AT TIME ZONE 'Europe/Lisbon')::date; v_valid date;
BEGIN
    SELECT * INTO j FROM jobs WHERE public_token = p_token AND length(p_token) >= 32 FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Link inválido.'; END IF;
    IF p_action NOT IN ('aprovar', 'recusar', 'atualizar') THEN RAISE EXCEPTION 'Ação inválida.'; END IF;
    IF j.status <> 'Em orçamento' THEN RAISE EXCEPTION 'Este orçamento já foi respondido.'; END IF;
    SELECT name INTO c FROM clients WHERE id = j.client_id;
    v_valid := wp_add_business_days(coalesce(j.quoted_on, v_today), 7);
    IF p_action = 'atualizar' THEN
        UPDATE jobs SET quote_update_requested = true WHERE id = j.id;
        PERFORM wp_notify('orcamento_atualizar', j.id, 'Pedido de atualização do orçamento · #' || j.reference || ' ' || c);
        RETURN jsonb_build_object('state', 'open', 'update_requested', true);
    END IF;
    IF v_today > v_valid THEN RAISE EXCEPTION 'Este orçamento já expirou. Pede uma atualização.'; END IF;
    IF p_action = 'aprovar' THEN
        UPDATE jobs SET status = 'Adjudicado', quote_answer = 'aprovado', client_due_proposal = p_due, quote_update_requested = false WHERE id = j.id;
        PERFORM wp_notify('orcamento_aprovado', j.id, 'Orçamento aprovado · #' || j.reference || ' ' || c,
                          CASE WHEN p_due IS NOT NULL AND p_due IS DISTINCT FROM j.due_date THEN 'O cliente prefere o prazo ' || to_char(p_due, 'DD/MM/YYYY') || '.' ELSE 'Passou a Adjudicado.' END);
        RETURN jsonb_build_object('state', 'approved');
    END IF;
    UPDATE jobs SET status = 'Cancelado', quote_answer = 'recusado' WHERE id = j.id;
    PERFORM wp_notify('orcamento_recusado', j.id, 'Orçamento recusado · #' || j.reference || ' ' || c, 'O trabalho passou a Cancelado.');
    RETURN jsonb_build_object('state', 'declined');
END $$;



-- ======= FASE 3 · avisos automáticos e agendamento de entregas =======
-- Tabelas / colunas
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS production_notified_at TIMESTAMPTZ;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS ready_notified_at TIMESTAMPTZ;
ALTER TABLE events ADD COLUMN IF NOT EXISTS delivery_id BIGINT;
DO $$ BEGIN
    ALTER TABLE events DROP CONSTRAINT IF EXISTS events_kind_check;
    ALTER TABLE events ADD CONSTRAINT events_kind_check CHECK (kind IN ('reuniao','instalacao','visita','entrega','bloqueio','outro'));
END $$;

CREATE TABLE IF NOT EXISTS deliveries (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    job_id      BIGINT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    day         DATE NOT NULL,
    period      TEXT NOT NULL CHECK (period IN ('manha','tarde')),
    status      TEXT NOT NULL CHECK (status IN ('pending','confirmed','proposed','cancelled','declined','done')),
    by_who      TEXT NOT NULL DEFAULT 'client' CHECK (by_who IN ('client','us')),
    replaces    BIGINT,
    contact_requested BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS deliveries_slot_idx ON deliveries (day, period) WHERE status IN ('pending','confirmed','proposed');
CREATE INDEX IF NOT EXISTS deliveries_job_idx ON deliveries (job_id);
CREATE TABLE IF NOT EXISTS delivery_blocks (
    day    DATE NOT NULL,
    period TEXT NOT NULL CHECK (period IN ('manha','tarde')),
    PRIMARY KEY (day, period)
);

-- Auxiliares de texto e horários
CREATE OR REPLACE FUNCTION wp_fmt_day(p_day date) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
    SELECT (ARRAY['dom','seg','ter','qua','qui','sex','sáb'])[extract(dow FROM p_day)::int + 1] || ', ' || extract(day FROM p_day)::int || ' '
           || (ARRAY['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'])[extract(month FROM p_day)::int];
$$;
CREATE OR REPLACE FUNCTION wp_period_label(p_period text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
    SELECT CASE p_period WHEN 'manha' THEN 'de manhã (9h–13h)' ELSE 'à tarde (14h–18h)' END;
$$;
CREATE OR REPLACE FUNCTION wp_period_start(p_day date, p_period text) RETURNS timestamptz
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT (p_day + CASE p_period WHEN 'manha' THEN time '09:00' ELSE time '14:00' END) AT TIME ZONE 'Europe/Lisbon';
$$;

-- Quantas entregas/eventos ocupam um período (os eventos da Agenda ligados a entregas não contam duas vezes).
CREATE OR REPLACE FUNCTION wp_slot_used(p_day date, p_period text) RETURNS integer
LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE v_ps time := CASE p_period WHEN 'manha' THEN time '09:00' ELSE time '14:00' END;
        v_pe time := CASE p_period WHEN 'manha' THEN time '13:00' ELSE time '18:00' END; v_n integer;
BEGIN
    SELECT (SELECT count(*) FROM deliveries WHERE day = p_day AND period = p_period AND status IN ('pending','confirmed','proposed'))
         + (SELECT count(*) FROM events e
             WHERE e.delivery_id IS NULL AND e.kind <> 'bloqueio'
               AND p_day BETWEEN e.start_on AND coalesce(e.end_on, e.start_on)
               AND (e.start_time IS NULL
                    OR (coalesce(CASE WHEN p_day = e.start_on THEN e.start_time END, time '00:00') < v_pe
                        AND coalesce(CASE WHEN p_day = coalesce(e.end_on, e.start_on) THEN coalesce(e.end_time, e.start_time + interval '1 hour') END, time '23:59:59') > v_ps)))
      INTO v_n;
    RETURN v_n;
END $$;

-- Bloqueado à mão, ou por um evento «Bloqueia entregas».
CREATE OR REPLACE FUNCTION wp_slot_blocked(p_day date, p_period text) RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE v_ps time := CASE p_period WHEN 'manha' THEN time '09:00' ELSE time '14:00' END;
        v_pe time := CASE p_period WHEN 'manha' THEN time '13:00' ELSE time '18:00' END;
BEGIN
    RETURN EXISTS (SELECT 1 FROM delivery_blocks WHERE day = p_day AND period = p_period)
        OR EXISTS (SELECT 1 FROM events e WHERE e.kind = 'bloqueio'
               AND p_day BETWEEN e.start_on AND coalesce(e.end_on, e.start_on)
               AND (e.start_time IS NULL
                    OR (coalesce(CASE WHEN p_day = e.start_on THEN e.start_time END, time '00:00') < v_pe
                        AND coalesce(CASE WHEN p_day = coalesce(e.end_on, e.start_on) THEN coalesce(e.end_time, e.start_time + interval '1 hour') END, time '23:59:59') > v_ps)));
END $$;

-- Regras para o cliente poder escolher: dia útil a partir do dia útil seguinte, ≥ 12 h de margem, não bloqueado, máx. 2 por período.
CREATE OR REPLACE FUNCTION wp_slot_ok(p_day date, p_period text) RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE v_today date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
BEGIN
    RETURN wp_is_business_day(p_day) AND p_day > v_today
       AND wp_period_start(p_day, p_period) - now() >= interval '12 hours'
       AND NOT wp_slot_blocked(p_day, p_period)
       AND wp_slot_used(p_day, p_period) < 2;
END $$;

-- Pedido de envio de email a um cliente (função de email). Nunca bloqueia: falhas ignoradas.
CREATE OR REPLACE FUNCTION wp_email_client(p_to text, p_subject text, p_text text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_url text; v_sec text;
BEGIN
    IF coalesce(btrim(p_to), '') = '' THEN RETURN; END IF;
    BEGIN
        SELECT value INTO v_url FROM app_settings WHERE key = 'email_fn_url';
        SELECT value INTO v_sec FROM app_settings WHERE key = 'email_secret';
        IF v_url IS NOT NULL AND v_sec IS NOT NULL THEN
            EXECUTE 'SELECT net.http_post(url := $1, headers := $2, body := $3)'
            USING v_url, jsonb_build_object('Content-Type', 'application/json', 'x-wp-secret', v_sec),
                  jsonb_build_object('mode', 'system_client', 'to', p_to, 'subject', p_subject, 'text', p_text);
        END IF;
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
END $$;

-- Mensagens ao cliente (todas as automáticas saem daqui). p_kind: producao | pronto | proposta | confirmada | recusada | cancelada_nos
CREATE OR REPLACE FUNCTION wp_job_email(p_job bigint, p_kind text, p_sender text DEFAULT NULL, p_day date DEFAULT NULL, p_period text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j jobs; c clients; v_app text; v_link text; v_sub text; v_txt text; v_sign text; v_ref text;
BEGIN
    SELECT * INTO j FROM jobs WHERE id = p_job; IF NOT FOUND THEN RETURN; END IF;
    SELECT * INTO c FROM clients WHERE id = j.client_id;
    IF coalesce(btrim(c.email), '') = '' THEN RETURN; END IF;
    SELECT value INTO v_app FROM app_settings WHERE key = 'app_url';
    IF v_app IS NULL THEN RETURN; END IF;
    v_link := rtrim(v_app, '/') || '/entrega.html?t=' || j.public_token;
    v_sign := coalesce(nullif(btrim(p_sender), ''), 'A equipa') || E'\nwhiteprints';
    v_ref := '#' || j.reference;
    IF p_kind = 'producao' THEN
        v_sub := 'O teu pedido ' || v_ref || ' está em produção';
        v_txt := 'Olá ' || c.name || E',\n\nBoas notícias: o teu pedido ' || v_ref || E' já está em produção. Assim que estiver pronto, avisamos-te para combinarmos a entrega.\n\nCom os melhores cumprimentos,\n' || v_sign;
    ELSIF p_kind = 'pronto' THEN
        v_sub := 'O teu pedido ' || v_ref || ' está pronto — escolhe a entrega';
        v_txt := 'Olá ' || c.name || E',\n\nO teu pedido ' || v_ref || E' está pronto. Escolhe o dia e o período que te convêm para a entrega (em mão, em dias úteis, de manhã das 9h às 13h ou à tarde das 14h às 18h):\n' || v_link || E'\n\nCom os melhores cumprimentos,\n' || v_sign;
    ELSIF p_kind = 'proposta' THEN
        v_sub := 'O teu pedido ' || v_ref || ' está pronto — proposta de entrega';
        v_txt := 'Olá ' || c.name || E',\n\nO teu pedido ' || v_ref || ' está pronto. Propomos entregá-lo em ' || wp_fmt_day(p_day) || ' ' || wp_period_label(p_period)
                 || E'. Podes confirmar, propor outra data ou pedir que te contactemos aqui:\n' || v_link || E'\n\nCom os melhores cumprimentos,\n' || v_sign;
    ELSIF p_kind = 'confirmada' THEN
        v_sub := 'Entrega confirmada — pedido ' || v_ref;
        v_txt := 'Olá ' || c.name || E',\n\nA entrega do pedido ' || v_ref || ' está confirmada para ' || wp_fmt_day(p_day) || ' ' || wp_period_label(p_period)
                 || E'. Se precisares de alterar ou cancelar (até 24 h antes), usa este link:\n' || v_link || E'\n\nCom os melhores cumprimentos,\n' || v_sign;
    ELSIF p_kind = 'recusada' THEN
        v_sub := 'Pedido de entrega ' || v_ref || ' — escolhe outra data';
        v_txt := 'Olá ' || c.name || E',\n\nInfelizmente não conseguimos a data que pediste para o pedido ' || v_ref || E'. Podes escolher outra neste link:\n' || v_link || E'\n\nCom os melhores cumprimentos,\n' || v_sign;
    ELSIF p_kind = 'cancelada_nos' THEN
        v_sub := 'Entrega do pedido ' || v_ref || ' cancelada — escolhe nova data';
        v_txt := 'Olá ' || c.name || E',\n\nTivemos de cancelar a entrega que estava marcada para o pedido ' || v_ref || E'. Pedimos desculpa. Podes escolher uma nova data neste link:\n' || v_link || E'\n\nCom os melhores cumprimentos,\n' || v_sign;
    ELSE RETURN; END IF;
    PERFORM wp_email_client(c.email, v_sub, v_txt);
END $$;

-- Cancelar entregas ativas de um trabalho (e remover os eventos da Agenda)
CREATE OR REPLACE FUNCTION wp_drop_deliveries(p_job bigint, p_new_status text DEFAULT 'cancelled') RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    DELETE FROM events WHERE delivery_id IN (SELECT id FROM deliveries WHERE job_id = p_job AND status IN ('pending','confirmed','proposed'));
    UPDATE deliveries SET status = p_new_status, updated_at = now() WHERE job_id = p_job AND status IN ('pending','confirmed','proposed');
END $$;

-- Evento «Entrega» na Agenda, ligado à entrega confirmada
CREATE OR REPLACE FUNCTION wp_delivery_event(p_delivery bigint) RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE d deliveries; j jobs; c text;
BEGIN
    SELECT * INTO d FROM deliveries WHERE id = p_delivery; IF NOT FOUND THEN RETURN; END IF;
    DELETE FROM events WHERE delivery_id = p_delivery;
    SELECT * INTO j FROM jobs WHERE id = d.job_id; SELECT name INTO c FROM clients WHERE id = j.client_id;
    INSERT INTO events (title, kind, start_on, start_time, end_time, client_id, job_id, delivery_id)
    VALUES ('Entrega #' || j.reference || ' · ' || c, 'entrega', d.day,
            CASE d.period WHEN 'manha' THEN time '09:00' ELSE time '14:00' END,
            CASE d.period WHEN 'manha' THEN time '13:00' ELSE time '18:00' END, j.client_id, j.id, d.id);
END $$;

-- Equipa: grelha de ocupação (para a Agenda e para escolher datas)
CREATE OR REPLACE FUNCTION wp_delivery_grid(p_from date, p_days integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE r jsonb := '[]'::jsonb; d date; p text; o jsonb;
BEGIN
    FOR d IN SELECT g::date FROM generate_series(p_from, p_from + greatest(least(p_days, 60), 1) - 1, interval '1 day') g LOOP
        o := jsonb_build_object('day', d, 'business', wp_is_business_day(d));
        FOREACH p IN ARRAY ARRAY['manha','tarde'] LOOP
            o := o || jsonb_build_object(p, jsonb_build_object('used', wp_slot_used(d, p),
                        'manual', EXISTS (SELECT 1 FROM delivery_blocks b WHERE b.day = d AND b.period = p),
                        'blocked', wp_slot_blocked(d, p)));
        END LOOP;
        r := r || jsonb_build_array(o);
    END LOOP;
    RETURN r;
END $$;

CREATE OR REPLACE FUNCTION wp_set_block(p_day date, p_period text, p_on boolean) RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    IF p_on THEN INSERT INTO delivery_blocks (day, period) VALUES (p_day, p_period) ON CONFLICT DO NOTHING;
    ELSE DELETE FROM delivery_blocks WHERE day = p_day AND period = p_period; END IF;
END $$;

-- Equipa: entregas de um trabalho
CREATE OR REPLACE FUNCTION wp_job_deliveries(p_job bigint) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'day', d.day, 'period', d.period, 'status', d.status, 'by_who', d.by_who,
             'replaces', d.replaces, 'contact_requested', d.contact_requested, 'used', wp_slot_used(d.day, d.period)) ORDER BY d.id), '[]'::jsonb)
    FROM deliveries d WHERE d.job_id = p_job AND d.status IN ('pending','confirmed','proposed');
$$;

DROP FUNCTION IF EXISTS wp_delivery_decide(bigint, text, text);
CREATE OR REPLACE FUNCTION wp_delivery_decide(p_id bigint, p_action text, p_sender text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE d deliveries; v_old deliveries;
BEGIN
    SELECT * INTO d FROM deliveries WHERE id = p_id FOR UPDATE;
    IF NOT FOUND OR d.status <> 'pending' THEN RAISE EXCEPTION 'Este pedido de entrega já não está pendente.'; END IF;
    IF p_action = 'aprovar' THEN
        IF d.replaces IS NOT NULL THEN
            DELETE FROM events WHERE delivery_id = d.replaces;
            UPDATE deliveries SET status = 'cancelled', updated_at = now() WHERE id = d.replaces AND status IN ('confirmed','pending','proposed');
        END IF;
        UPDATE deliveries SET status = 'confirmed', updated_at = now() WHERE id = d.id;
        PERFORM wp_delivery_event(d.id);
        PERFORM wp_job_email(d.job_id, 'confirmada', p_sender, d.day, d.period);
    ELSIF p_action = 'recusar' THEN
        UPDATE deliveries SET status = 'declined', updated_at = now() WHERE id = d.id;
        PERFORM wp_job_email(d.job_id, 'recusada', p_sender);
    ELSE RAISE EXCEPTION 'Ação inválida.'; END IF;
END $$;

-- Equipa propõe uma data (ex.: prazo muito próximo, ou propor outra data ao pedido do cliente)
CREATE OR REPLACE FUNCTION wp_delivery_propose(p_job bigint, p_day date, p_period text, p_sender text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_conf deliveries;
BEGIN
    IF p_period NOT IN ('manha','tarde') THEN RAISE EXCEPTION 'Período inválido.'; END IF;
    IF NOT EXISTS (SELECT 1 FROM jobs WHERE id = p_job AND status = 'Completo') THEN RAISE EXCEPTION 'A entrega só se propõe a trabalhos «Completo».'; END IF;
    UPDATE deliveries SET status = 'cancelled', updated_at = now() WHERE job_id = p_job AND status IN ('pending','proposed');
    SELECT * INTO v_conf FROM deliveries WHERE job_id = p_job AND status = 'confirmed' LIMIT 1;
    INSERT INTO deliveries (job_id, day, period, status, by_who, replaces) VALUES (p_job, p_day, p_period, 'proposed', 'us', v_conf.id);
    UPDATE jobs SET ready_notified_at = coalesce(ready_notified_at, now()) WHERE id = p_job;
    PERFORM wp_job_email(p_job, 'proposta', p_sender, p_day, p_period);
END $$;

CREATE OR REPLACE FUNCTION wp_delivery_cancel(p_job bigint, p_sender text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    PERFORM wp_drop_deliveries(p_job);
    PERFORM wp_job_email(p_job, 'cancelada_nos', p_sender);
END $$;

-- Reenviar o aviso «pronto» (escolha da entrega pelo cliente)
CREATE OR REPLACE FUNCTION wp_resend_ready(p_job bigint, p_sender text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    PERFORM wp_job_email(p_job, 'pronto', p_sender);
    UPDATE jobs SET ready_notified_at = coalesce(ready_notified_at, now()) WHERE id = p_job;
END $$;

-- ---- funções PÚBLICAS (entrega.html) ----
CREATE OR REPLACE FUNCTION wp_public_delivery(p_token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j jobs; c text; v_today date := (now() AT TIME ZONE 'Europe/Lisbon')::date; r jsonb := '[]'::jsonb; d date; o jsonb; p text; v_state text; v_cur jsonb; v_prop jsonb; v_pend jsonb;
BEGIN
    SELECT * INTO j FROM jobs WHERE public_token = p_token AND length(p_token) >= 32;
    IF NOT FOUND THEN RETURN jsonb_build_object('state', 'invalid'); END IF;
    SELECT name INTO c FROM clients WHERE id = j.client_id;
    v_state := CASE WHEN j.status = 'Completo' THEN 'ready' WHEN j.status = 'Entregue' THEN 'done'
                    WHEN j.status IN ('Adjudicado','Em criação','Em prova','Em produção') THEN 'not_ready' ELSE 'invalid' END;
    IF v_state NOT IN ('ready') THEN RETURN jsonb_build_object('state', v_state, 'reference', j.reference, 'client_name', c); END IF;
    SELECT jsonb_build_object('id', id, 'day', day, 'period', period, 'can_change', wp_period_start(day, period) - now() >= interval '24 hours') INTO v_cur
      FROM deliveries WHERE job_id = j.id AND status = 'confirmed' ORDER BY id DESC LIMIT 1;
    SELECT jsonb_build_object('id', id, 'day', day, 'period', period) INTO v_prop FROM deliveries WHERE job_id = j.id AND status = 'proposed' ORDER BY id DESC LIMIT 1;
    SELECT jsonb_build_object('id', id, 'day', day, 'period', period, 'replaces', replaces) INTO v_pend FROM deliveries WHERE job_id = j.id AND status = 'pending' ORDER BY id DESC LIMIT 1;
    FOR d IN SELECT g::date FROM generate_series(v_today + 1, v_today + 35, interval '1 day') g LOOP
        IF NOT wp_is_business_day(d) THEN CONTINUE; END IF;
        r := r || jsonb_build_array(jsonb_build_object('day', d, 'manha', wp_slot_ok(d, 'manha'), 'tarde', wp_slot_ok(d, 'tarde')));
    END LOOP;
    RETURN jsonb_build_object('state', 'ready', 'reference', j.reference, 'client_name', c, 'current', v_cur, 'proposal', v_prop, 'pending', v_pend,
                              'slots', r, 'due_date', j.due_date);
END $$;

CREATE OR REPLACE FUNCTION wp_public_delivery_book(p_token text, p_day date, p_period text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j jobs; c text; v_conf deliveries; v_id bigint; v_kind text := 'entrega_pedida';
BEGIN
    SELECT * INTO j FROM jobs WHERE public_token = p_token AND length(p_token) >= 32 FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Link inválido.'; END IF;
    IF j.status <> 'Completo' THEN RAISE EXCEPTION 'Este pedido não está disponível para entrega neste momento.'; END IF;
    IF p_period NOT IN ('manha','tarde') OR p_day IS NULL THEN RAISE EXCEPTION 'Escolhe um dia e um período.'; END IF;
    IF NOT wp_slot_ok(p_day, p_period) THEN RAISE EXCEPTION 'Esse período já não está disponível. Escolhe outro, por favor.'; END IF;
    SELECT * INTO v_conf FROM deliveries WHERE job_id = j.id AND status = 'confirmed' ORDER BY id DESC LIMIT 1;
    IF FOUND AND wp_period_start(v_conf.day, v_conf.period) - now() < interval '24 hours' THEN
        RAISE EXCEPTION 'Já só é possível alterar a entrega até 24 h antes. Fala connosco, por favor.'; END IF;
    UPDATE deliveries SET status = 'cancelled', updated_at = now() WHERE job_id = j.id AND status IN ('pending','proposed');
    INSERT INTO deliveries (job_id, day, period, status, by_who, replaces) VALUES (j.id, p_day, p_period, 'pending', 'client', v_conf.id) RETURNING id INTO v_id;
    SELECT name INTO c FROM clients WHERE id = j.client_id;
    IF v_conf.id IS NOT NULL THEN v_kind := 'entrega_reagendada'; END IF;
    PERFORM wp_notify(v_kind, j.id, CASE WHEN v_conf.id IS NULL THEN 'Pedido de entrega' ELSE 'Pedido para reagendar a entrega' END || ' · #' || j.reference || ' ' || c,
                      wp_fmt_day(p_day) || ' ' || wp_period_label(p_period) || E'\nAprove ou proponha outra data na app.');
    RETURN jsonb_build_object('ok', true);
END $$;

CREATE OR REPLACE FUNCTION wp_public_delivery_answer(p_token text, p_action text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j jobs; c text; d deliveries;
BEGIN
    SELECT * INTO j FROM jobs WHERE public_token = p_token AND length(p_token) >= 32 FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Link inválido.'; END IF;
    IF j.status <> 'Completo' THEN RAISE EXCEPTION 'Este pedido não está disponível para entrega neste momento.'; END IF;
    SELECT name INTO c FROM clients WHERE id = j.client_id;
    IF p_action = 'confirmar' THEN
        SELECT * INTO d FROM deliveries WHERE job_id = j.id AND status = 'proposed' ORDER BY id DESC LIMIT 1 FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Não há nenhuma data proposta para confirmar.'; END IF;
        IF d.replaces IS NOT NULL THEN
            DELETE FROM events WHERE delivery_id = d.replaces;
            UPDATE deliveries SET status = 'cancelled', updated_at = now() WHERE id = d.replaces AND status = 'confirmed';
        END IF;
        UPDATE deliveries SET status = 'confirmed', updated_at = now() WHERE id = d.id;
        PERFORM wp_delivery_event(d.id);
        PERFORM wp_notify('entrega_confirmada', j.id, 'Entrega confirmada pelo cliente · #' || j.reference || ' ' || c, wp_fmt_day(d.day) || ' ' || wp_period_label(d.period));
    ELSIF p_action = 'contactar' THEN
        UPDATE deliveries SET contact_requested = TRUE, updated_at = now() WHERE job_id = j.id AND status IN ('proposed','pending');
        PERFORM wp_notify('entrega_contactar', j.id, 'O cliente pede para ser contactado · #' || j.reference || ' ' || c, 'Quer combinar a entrega por contacto direto.');
    ELSIF p_action = 'cancelar' THEN
        SELECT * INTO d FROM deliveries WHERE job_id = j.id AND status = 'confirmed' ORDER BY id DESC LIMIT 1 FOR UPDATE;
        IF FOUND AND wp_period_start(d.day, d.period) - now() < interval '24 hours' THEN
            RAISE EXCEPTION 'Já só é possível cancelar a entrega até 24 h antes. Fala connosco, por favor.'; END IF;
        PERFORM wp_drop_deliveries(j.id);
        PERFORM wp_notify('entrega_cancelada', j.id, 'Entrega cancelada pelo cliente · #' || j.reference || ' ' || c, 'O cliente cancelou a entrega.');
    ELSE RAISE EXCEPTION 'Ação inválida.'; END IF;
    RETURN jsonb_build_object('ok', true);
END $$;



-- 4. SEGURANÇA -------------------------------------------------------------------------
-- Só quem está autenticado E autorizado (wp_is_member) lê ou escreve. O resto da internet não vê nada.

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_settings FROM anon, authenticated;     -- segredos: só as funções (SECURITY DEFINER) leem
REVOKE ALL ON team_members FROM authenticated;          -- a lista de autorizados só é lida pela função

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;
-- Páginas públicas (pedido.html / orcamento.html): só estas funções, e só com o token certo.
GRANT USAGE ON SCHEMA public TO anon;
GRANT EXECUTE ON FUNCTION wp_public_request(text), wp_public_submit(text, jsonb), wp_public_quote(text),
                          wp_public_ping(text, integer), wp_public_answer(text, text, date) TO anon;
GRANT EXECUTE ON FUNCTION wp_public_delivery(text), wp_public_delivery_book(text, date, text), wp_public_delivery_answer(text, text) TO anon;

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['meta','team_members','users','clients','contacts','suppliers','catalog_items',
                             'jobs','job_items','tasks','files','events','rolls','vinyls','tapes','notifications','deliveries','delivery_blocks'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('DROP POLICY IF EXISTS wp_team_only ON %I', t);
        IF t <> 'team_members' THEN   -- team_members fica sem política: ninguém a lê diretamente
            EXECUTE format('CREATE POLICY wp_team_only ON %I FOR ALL TO authenticated USING ((SELECT wp_is_member())) WITH CHECK ((SELECT wp_is_member()))', t);
        END IF;
    END LOOP;
END $$;


-- 5. ARMAZENAMENTO DE FICHEIROS (privado) -----------------------------------------------

INSERT INTO storage.buckets (id, name, public) VALUES ('whiteprints-files', 'whiteprints-files', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS wp_files_team_only ON storage.objects;
CREATE POLICY wp_files_team_only ON storage.objects FOR ALL TO authenticated
    USING (bucket_id = 'whiteprints-files' AND (SELECT public.wp_is_member()))
    WITH CHECK (bucket_id = 'whiteprints-files' AND (SELECT public.wp_is_member()));

-- Clientes sem sessão só podem ENVIAR ficheiros do pedido (pasta pedidos/…); não conseguem ver nem apagar nada.
DROP POLICY IF EXISTS wp_files_public_upload ON storage.objects;
CREATE POLICY wp_files_public_upload ON storage.objects FOR INSERT TO anon
    WITH CHECK (bucket_id = 'whiteprints-files' AND name LIKE 'pedidos/%');


-- =====================================================================
-- SITE whiteprints.pt (tem de ficar no FIM deste ficheiro: repõe as permissões
-- públicas do site depois dos REVOKE de cima). Não apagar.
-- =====================================================================

-- whiteprints.pt — site (correr no SQL Editor do Supabase da app)
-- MELHOR AINDA: copie todo este ficheiro para o FIM do supabase_setup.sql da app.
-- Assim, sempre que correrem o SQL da app, o site continua a funcionar.
-- Seguro de repetir: não apaga nada.
-- IMPORTANTE: se voltarem a correr o supabase_setup.sql da APP, corram este a seguir
-- (o da app retira as permissões de leitura pública e o site deixa de ver os textos e trabalhos).
-- Quem pode alterar: só utilizadores com sessão iniciada (as contas do André e da Marina;
-- o registo de novas contas está desligado no Supabase).

-- 1) Textos do site (cada linha é um texto: chave → valor)
create table if not exists public.site_textos (
  chave text primary key,
  valor text not null default '',
  atualizado_em timestamptz not null default now()
);

-- 2) Trabalhos da faixa «02 Trabalhos»
create table if not exists public.site_trabalhos (
  id uuid primary key default gen_random_uuid(),
  titulo text not null default '',
  categoria text not null default '',
  imagem text,                      -- caminho no Storage (bucket «site»)
  ordem integer not null default 0,
  visivel boolean not null default true,
  criado_em timestamptz not null default now()
);

-- 3) Pedidos de orçamento enviados pelo formulário do site
create table if not exists public.site_pedidos (
  id uuid primary key default gen_random_uuid(),
  criado_em timestamptz not null default now(),
  detalhes text not null check (char_length(detalhes) between 1 and 4000),
  email text not null check (char_length(email) between 3 and 200),
  telefone text not null check (char_length(telefone) between 6 and 40),
  prazo date,
  whatsapp boolean not null default false,
  precisa_design boolean not null default false,
  visto boolean not null default false
);

alter table public.site_textos enable row level security;
alter table public.site_trabalhos enable row level security;
alter table public.site_pedidos enable row level security;

-- Leitura pública dos textos e dos trabalhos visíveis
drop policy if exists "site_textos ler" on public.site_textos;
create policy "site_textos ler" on public.site_textos for select using (true);
drop policy if exists "site_textos editar" on public.site_textos;
create policy "site_textos editar" on public.site_textos for all to authenticated using (true) with check (true);

drop policy if exists "site_trabalhos ler" on public.site_trabalhos;
create policy "site_trabalhos ler" on public.site_trabalhos for select using (visivel or auth.role() = 'authenticated');
drop policy if exists "site_trabalhos editar" on public.site_trabalhos;
create policy "site_trabalhos editar" on public.site_trabalhos for all to authenticated using (true) with check (true);

-- Pedidos: qualquer visitante pode ENVIAR; só vocês podem ver, marcar e apagar
drop policy if exists "site_pedidos enviar" on public.site_pedidos;
create policy "site_pedidos enviar" on public.site_pedidos for insert to anon, authenticated with check (visto = false);
drop policy if exists "site_pedidos gerir" on public.site_pedidos;
create policy "site_pedidos gerir" on public.site_pedidos for all to authenticated using (true) with check (true);

grant usage on schema public to anon, authenticated;
grant select on public.site_textos, public.site_trabalhos to anon;
grant insert on public.site_pedidos to anon;
grant all on public.site_textos, public.site_trabalhos, public.site_pedidos to authenticated;

-- 4) Imagens: bucket público «site» (fotos dos trabalhos e imagem de partilha)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site', 'site', true, 10485760, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true;

drop policy if exists "site imagens ler" on storage.objects;
create policy "site imagens ler" on storage.objects for select using (bucket_id = 'site');
drop policy if exists "site imagens enviar" on storage.objects;
create policy "site imagens enviar" on storage.objects for insert to authenticated with check (bucket_id = 'site');
drop policy if exists "site imagens alterar" on storage.objects;
create policy "site imagens alterar" on storage.objects for update to authenticated using (bucket_id = 'site');
drop policy if exists "site imagens apagar" on storage.objects;
create policy "site imagens apagar" on storage.objects for delete to authenticated using (bucket_id = 'site');

-- 5) «Receber formulário» no site → igual a carregar em «Novo pedido» na app:
--    cria (ou encontra) o cliente pelo email, cria o trabalho «Pedido recebido» com link,
--    e envia automaticamente ao cliente o email com o link pedido.html para preencher.
--    Se a mesma pessoa pedir outra vez nas 24 h seguintes e ainda não preencheu, reenvia o mesmo link
--    em vez de criar outro trabalho.
DROP FUNCTION IF EXISTS public.wp_site_submit(text, jsonb);
CREATE OR REPLACE FUNCTION public.wp_site_request(p_name text, p_email text, p_website text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_name text := left(btrim(coalesce(p_name, '')), 200);
    v_email text := lower(btrim(coalesce(p_email, '')));
    v_client bigint; v_id bigint; v_ref text; v_token text; v_app text; v_link text; v_ok boolean;
    v_origem constant text := 'Pedido feito no site whiteprints.pt.';
BEGIN
    IF coalesce(p_website, '') <> '' THEN RAISE EXCEPTION 'Pedido inválido.'; END IF;
    IF v_name = '' THEN RAISE EXCEPTION 'Indique o seu nome.'; END IF;
    IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'Indique um email válido.'; END IF;
    IF (SELECT count(*) FROM jobs WHERE notes = v_origem AND created_at > now() - interval '10 minutes') >= 10 THEN
        RAISE EXCEPTION 'Recebemos muitos pedidos neste momento. Tente daqui a alguns minutos ou escreva para info@whiteprints.pt.';
    END IF;

    SELECT value INTO v_app FROM app_settings WHERE key = 'app_url';
    v_app := rtrim(coalesce(nullif(btrim(v_app), ''), 'https://app.whiteprints.pt'), '/');
    v_ok := EXISTS (SELECT 1 FROM app_settings WHERE key = 'email_fn_url') AND EXISTS (SELECT 1 FROM app_settings WHERE key = 'email_secret');

    -- cliente: pelo email (cliente ou contacto); senão cria um novo
    SELECT id INTO v_client FROM clients WHERE lower(btrim(email)) = v_email ORDER BY id LIMIT 1;
    IF v_client IS NULL THEN SELECT client_id INTO v_client FROM contacts WHERE lower(btrim(email)) = v_email ORDER BY id LIMIT 1; END IF;
    IF v_client IS NULL THEN
        INSERT INTO clients (name, email, source, status) VALUES (v_name, v_email, 'formulario', 'lead') RETURNING id INTO v_client;
    END IF;

    -- já pediu há pouco e ainda não preencheu? reenvia o mesmo link
    SELECT id, reference, public_token INTO v_id, v_ref, v_token FROM jobs
     WHERE client_id = v_client AND status = 'Pedido recebido' AND request_at IS NULL AND notes = v_origem
       AND created_at > now() - interval '24 hours' AND public_token IS NOT NULL
     ORDER BY created_at DESC LIMIT 1;
    IF v_id IS NULL THEN
        v_token := wp_new_token();
        INSERT INTO jobs (reference, client_id, category, status, public_token, notes)
        VALUES (wp_next_job_number(), v_client, 'outro', 'Pedido recebido', v_token, v_origem)
        RETURNING id, reference INTO v_id, v_ref;
        PERFORM wp_notify('pedido_site', v_id, 'Novo contacto do site · #' || v_ref || ' ' || v_name,
            v_name || ' · ' || v_email || E'\n' ||
            CASE WHEN v_ok THEN 'O link do pedido foi enviado automaticamente por email.'
                 ELSE 'ATENÇÃO: o email automático não está configurado — envie o link a partir do trabalho.' END);
    END IF;

    v_link := v_app || '/pedido.html?t=' || v_token;
    PERFORM wp_email_client(v_email, 'O seu pedido — whiteprints',
        'Olá ' || v_name || E',\n\nObrigado pelo seu contacto. Para prepararmos o seu orçamento, pedimos que preencha este pedido (demora cerca de 2 minutos):\n' ||
        v_link || E'\n\nObrigado,\nA equipa whiteprints');
    RETURN jsonb_build_object('ok', true, 'reference', v_ref, 'email_enviado', v_ok);
END $$;

REVOKE ALL ON FUNCTION public.wp_site_request(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.wp_site_request(text, text, text) TO anon, authenticated;
