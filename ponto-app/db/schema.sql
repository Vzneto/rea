-- Scala Ponto — schema enxuto (só o que a Scala usa no Registro Ponto).
-- Postgres 16. Idempotente via IF NOT EXISTS onde possível.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ---------- Empresa ----------
CREATE TABLE IF NOT EXISTS company (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id   text UNIQUE,                 -- id vindo do Registro Ponto (rastreio)
  name          text NOT NULL,
  trade_name    text,
  document      text,                        -- CNPJ
  email         text,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- ---------- Cadastros ----------
CREATE TABLE IF NOT EXISTS department (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id   text UNIQUE,
  name          text NOT NULL,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS role (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id   text UNIQUE,
  name          text NOT NULL,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Jornada de trabalho
CREATE TABLE IF NOT EXISTS workday (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id   text UNIQUE,
  name          text NOT NULL,
  workday_type  text,                        -- Normal, etc.
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Períodos da jornada (segunda-quinta 13:00-18:00, flags de virada de dia)
CREATE TABLE IF NOT EXISTS workday_period (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workday_id    uuid NOT NULL REFERENCES workday(id) ON DELETE CASCADE,
  start_weekday text,
  end_weekday   text,
  times         jsonb NOT NULL DEFAULT '[]'  -- [{startTime,endTime,startTimeIsNextDay,...}]
);
CREATE INDEX IF NOT EXISTS ix_workday_period_workday ON workday_period(workday_id);

-- ---------- Colaboradores ----------
CREATE TABLE IF NOT EXISTS employee (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id      text UNIQUE,
  name             text NOT NULL,
  badge            text,                     -- crachá / matrícula
  email            text,
  document         text,                     -- CPF
  pis              text,
  active           boolean NOT NULL DEFAULT true,
  admission_date   date,
  activation_date  date,
  deactivation_date date,
  scale            text,                     -- Normal...
  daily_hours      text,                     -- "08:00"
  has_dsr          boolean DEFAULT false,
  has_night_shift  boolean DEFAULT false,
  has_comp_time    boolean DEFAULT false,    -- banco de horas
  comp_time_start_date date,
  department_id    uuid REFERENCES department(id),
  role_id          uuid REFERENCES role(id),
  workday_id       uuid REFERENCES workday(id),
  pin_hash         text,                     -- PIN para bater ponto no app/quiosque
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_employee_dept ON employee(department_id);
CREATE INDEX IF NOT EXISTS ix_employee_active ON employee(active);

-- ---------- Usuários (gestores) e permissões ----------
CREATE TABLE IF NOT EXISTS permission_group (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id   text UNIQUE,
  name          text NOT NULL,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS permission_group_permission (
  group_id   uuid NOT NULL REFERENCES permission_group(id) ON DELETE CASCADE,
  permission text NOT NULL,
  PRIMARY KEY (group_id, permission)
);

CREATE TABLE IF NOT EXISTS app_user (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id          text UNIQUE,
  name                 text NOT NULL,
  email                text UNIQUE,
  password_hash        text,
  permission_group_id  uuid REFERENCES permission_group(id),
  has_general_permission boolean NOT NULL DEFAULT false,
  is_super_admin       boolean NOT NULL DEFAULT false,
  active               boolean NOT NULL DEFAULT true,
  created_at           timestamptz NOT NULL DEFAULT now()
);

-- ---------- Marcações (ponto) ----------
-- NSR: número sequencial de registro, imutável (base para AFD/AEJ).
CREATE SEQUENCE IF NOT EXISTS clocking_nsr_seq;
CREATE TABLE IF NOT EXISTS clocking (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id   text UNIQUE,
  nsr           bigint NOT NULL DEFAULT nextval('clocking_nsr_seq'),
  employee_id   uuid NOT NULL REFERENCES employee(id),
  register_date timestamptz NOT NULL,
  source        text,                        -- Web, App, Request
  has_gps       boolean DEFAULT false,
  ip            text,
  latitude      double precision,
  longitude     double precision,
  device_model  text,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_clocking_emp_date ON clocking(employee_id, register_date);
CREATE INDEX IF NOT EXISTS ix_clocking_date ON clocking(register_date);
CREATE UNIQUE INDEX IF NOT EXISTS ux_clocking_nsr ON clocking(nsr);

-- ---------- Tratativas ----------
CREATE TABLE IF NOT EXISTS clocking_justification (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id    text UNIQUE,
  employee_id    uuid NOT NULL REFERENCES employee(id),
  reference_date date NOT NULL,
  description    text,
  status         text NOT NULL DEFAULT 'Pending',  -- Pending|Approved|Rejected
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_just_emp ON clocking_justification(employee_id);

CREATE TABLE IF NOT EXISTS absence_leave (          -- afastamentos
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id    text UNIQUE,
  employee_id    uuid NOT NULL REFERENCES employee(id),
  start_date     date NOT NULL,
  end_date       date,
  description    text,
  status         text NOT NULL DEFAULT 'Pending',
  attachments_count int NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS excused_absence (        -- abonos
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id    text UNIQUE,
  employee_id    uuid NOT NULL REFERENCES employee(id),
  date           date NOT NULL,
  start_time     text,
  end_time       text,
  description    text,
  status         text NOT NULL DEFAULT 'Pending',
  attachments_count int NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vacation (               -- férias
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id    text UNIQUE,
  employee_id    uuid NOT NULL REFERENCES employee(id),
  start_date     date NOT NULL,
  end_date       date NOT NULL,
  observation    text,
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS holiday (                -- feriados
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id     text UNIQUE,
  description     text NOT NULL,
  date            date NOT NULL,
  for_all_employees boolean NOT NULL DEFAULT true,
  active          boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS holiday_department (
  holiday_id    uuid NOT NULL REFERENCES holiday(id) ON DELETE CASCADE,
  department_id uuid NOT NULL REFERENCES department(id) ON DELETE CASCADE,
  PRIMARY KEY (holiday_id, department_id)
);

CREATE TABLE IF NOT EXISTS comp_time_policy (       -- política de banco de horas
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id   text UNIQUE,
  name          text NOT NULL,
  end_date      date,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- ---------- Ciclo de fechamento ----------
CREATE TABLE IF NOT EXISTS cycle (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id   text UNIQUE,
  start_date    date NOT NULL,
  end_date      date NOT NULL,
  status        text NOT NULL DEFAULT 'Open',  -- Open|Closed
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS cycle_audit (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id      uuid NOT NULL REFERENCES cycle(id) ON DELETE CASCADE,
  user_name     text,
  action        text,
  reason        text,
  changed_at    timestamptz NOT NULL DEFAULT now()
);

-- ---------- Integração (chaves de API para os sistemas da Scala) ----------
CREATE TABLE IF NOT EXISTS api_key (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  key_hash      text NOT NULL,
  scopes        text[] NOT NULL DEFAULT '{read}',
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_used_at  timestamptz
);

-- Metadados do seed / origem
CREATE TABLE IF NOT EXISTS sync_meta (
  key        text PRIMARY KEY,
  value      jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
