-- ============================================================================
-- Radar de Compras — desenho do banco (Supabase/Postgres) para a fase com conta
-- ============================================================================
-- ATENÇÃO: este arquivo é DESENHO, não foi aplicado em nenhum projeto.
-- A v1 do site é estática (HTML + data/*.json + localStorage) e não precisa
-- de banco: o catálogo de lojas/cupons é público, igual para todo mundo, e
-- favorito/alerta pessoal cabe no aparelho. O Supabase entra quando quem
-- mantém o site quiser sincronizar favoritos e alertas entre aparelhos, com login Google
-- igual ao CineRadar. Justificativa completa em docs/arquitetura-publicacao.md.
--
-- Modelo:
--   * O catálogo (lojas, ofertas, cupons curados) continua nos JSONs do
--     repositório. Por isso `loja_id` é texto com o slug do JSON
--     (ex.: 'mercado-livre'), sem chave estrangeira: a fonte da verdade do
--     catálogo é o Git, e id estável é regra do contrato de dados.
--   * O banco guarda só o que é do usuário: perfil, favoritos, alertas,
--     lojas que ele adicionou e cupons que ele sugeriu.
--   * RLS ligado em tudo: cada usuário lê/escreve só o que é dele. A única
--     leitura pública é cupom sugerido já APROVADO (e loja adicionada nunca
--     é pública sem curadoria virar JSON).
--   * Aprovação (mudar status para 'aprovado') NÃO é feita pelo usuário:
--     as policies de update travam o status em 'pendente'. Quem aprova é a
--     curadoria, pelo painel do Supabase ou por função com service_role no
--     servidor — service_role nunca vai para o front-end nem para o repo.
--   * A chave anon/publishable pode ir no front (ela é pública por desenho);
--     quem protege os dados é o RLS abaixo.
--
-- Para aplicar (quando a fase chegar): colar no SQL Editor do projeto novo
-- do Supabase, conferir o resultado em Authentication > Policies e testar
-- com dois usuários diferentes antes de liberar o login no site.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- profiles: 1 linha por usuário do Auth, criada no primeiro login.
-- ----------------------------------------------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  nome_exibicao text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
comment on table public.profiles is
  'Perfil público mínimo do usuário logado (login Google). Sem dado sensível: nada de CPF, endereço ou telefone aqui.';
comment on column public.profiles.id is 'Mesmo uuid de auth.users; apagar a conta apaga o perfil.';

-- ----------------------------------------------------------------------------
-- favoritos: lojas marcadas pelo usuário (sincroniza o que hoje é localStorage).
-- ----------------------------------------------------------------------------
create table public.favoritos (
  id        uuid primary key default gen_random_uuid(),
  user_id   uuid not null references auth.users (id) on delete cascade,
  loja_id   text not null check (loja_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  criado_em timestamptz not null default now(),
  unique (user_id, loja_id)
);
comment on table public.favoritos is
  'Lojas favoritas do usuário. loja_id é o slug do catálogo em data/*.json.';
comment on column public.favoritos.loja_id is
  'Slug estável da loja no JSON; se a loja sair do catálogo, a linha vira órfã e o front simplesmente ignora.';

-- ----------------------------------------------------------------------------
-- alertas: "me avisa quando sair cupom/oferta" por loja ou por categoria.
-- ----------------------------------------------------------------------------
create table public.alertas (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  loja_id    text check (loja_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  categoria  text,
  tipo       text not null default 'cupom_novo'
             check (tipo in ('cupom_novo', 'oferta_nova', 'qualquer_novidade')),
  canal      text not null default 'email'
             check (canal in ('email')),
  ativo      boolean not null default true,
  criado_em  timestamptz not null default now(),
  check (loja_id is not null or categoria is not null)
);
comment on table public.alertas is
  'Alertas do usuário por loja (loja_id) ou por categoria. Disparo é trabalho de função agendada no servidor, nunca do navegador.';
comment on column public.alertas.canal is
  'Só e-mail por enquanto; push/WhatsApp exigiriam consentimento e integração próprios.';

-- Um alerta ativo por combinação: evita duplicar ao clicar duas vezes.
create unique index alertas_unicos_ativos
  on public.alertas (user_id, tipo, coalesce(loja_id, ''), coalesce(categoria, ''))
  where ativo;

-- ----------------------------------------------------------------------------
-- adicoes_usuario: lojas que o usuário cadastrou para ele mesmo.
-- Não é catálogo público: só vira loja do site se a curadoria aprovar e
-- incluir no JSON (aí ganha id estável e entra no fluxo normal).
-- ----------------------------------------------------------------------------
create table public.adicoes_usuario (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  nome          text not null check (char_length(btrim(nome)) > 0),
  url           text not null check (url ~ '^https?://[^[:space:]]+$'),
  categoria     text,
  observacao    text,
  status        text not null default 'pendente'
                check (status in ('pendente', 'aprovada', 'recusada')),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
comment on table public.adicoes_usuario is
  'Loja adicionada pelo usuário para uso próprio; status controla se a curadoria promoveu ao catálogo. Nunca é lida por outro usuário.';
comment on column public.adicoes_usuario.status is
  'Usuário só cria/edita como pendente; aprovada/recusada é decisão da curadoria.';

-- ----------------------------------------------------------------------------
-- cupons_sugeridos: cupom que o usuário achou e sugeriu.
-- É a única tabela com leitura pública, e só das linhas aprovadas: cupom
-- pendente pode ser falso, vencido ou isca, então não aparece para ninguém
-- além de quem sugeriu até passar pela curadoria (mesma regra do status
-- candidato/confirmado nos JSONs).
-- ----------------------------------------------------------------------------
create table public.cupons_sugeridos (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references auth.users (id) on delete set null,
  loja_id       text not null check (loja_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  codigo        text,
  titulo        text not null check (char_length(btrim(titulo)) > 0),
  desconto      text,
  condicoes     text not null check (char_length(btrim(condicoes)) > 0),
  fonte_url     text not null check (fonte_url ~ '^https?://[^[:space:]]+$'),
  validade      date,
  status        text not null default 'pendente'
                check (status in ('pendente', 'aprovado', 'recusado', 'expirado')),
  criado_em     timestamptz not null default now(),
  aprovado_em   timestamptz,
  check (codigo is not null or desconto is not null)
);
comment on table public.cupons_sugeridos is
  'Cupom sugerido por usuário. Leitura pública só quando status = aprovado; pendente só quem sugeriu vê.';
comment on column public.cupons_sugeridos.user_id is
  'Quem sugeriu; set null ao apagar a conta para o cupom aprovado não sumir do site.';
comment on column public.cupons_sugeridos.fonte_url is
  'Onde o cupom foi visto. Sem fonte não entra, mesma regra do validador dos JSONs.';

-- ----------------------------------------------------------------------------
-- Índices de leitura frequente
-- ----------------------------------------------------------------------------
create index favoritos_user_idx        on public.favoritos (user_id);
create index alertas_user_idx          on public.alertas (user_id) where ativo;
create index alertas_loja_idx          on public.alertas (loja_id) where ativo;
create index adicoes_user_idx          on public.adicoes_usuario (user_id);
create index cupons_sugeridos_loja_idx on public.cupons_sugeridos (loja_id)
  where status = 'aprovado';
create index cupons_sugeridos_user_idx on public.cupons_sugeridos (user_id);
create index cupons_sugeridos_fila_idx on public.cupons_sugeridos (criado_em)
  where status = 'pendente';

-- ----------------------------------------------------------------------------
-- atualizado_em automático
-- ----------------------------------------------------------------------------
create or replace function public.tocar_atualizado_em()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.atualizado_em := now();
  return new;
end;
$$;
comment on function public.tocar_atualizado_em() is
  'Mantém atualizado_em em profiles e adicoes_usuario sem depender do front.';

create trigger profiles_atualizado
  before update on public.profiles
  for each row execute function public.tocar_atualizado_em();

create trigger adicoes_atualizado
  before update on public.adicoes_usuario
  for each row execute function public.tocar_atualizado_em();

-- ============================================================================
-- Row Level Security
-- Regra geral: autenticado só mexe no que é dele (auth.uid() = user_id).
-- anon (visitante sem login) só lê cupom sugerido aprovado — mais nada.
-- ============================================================================
alter table public.profiles         enable row level security;
alter table public.favoritos        enable row level security;
alter table public.alertas          enable row level security;
alter table public.adicoes_usuario  enable row level security;
alter table public.cupons_sugeridos enable row level security;

-- profiles: só o próprio dono lê e edita. Sem leitura pública de perfil.
create policy "profiles: dono lê o próprio"
  on public.profiles for select to authenticated
  using (auth.uid() = id);
create policy "profiles: dono cria o próprio"
  on public.profiles for insert to authenticated
  with check (auth.uid() = id);
create policy "profiles: dono edita o próprio"
  on public.profiles for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- favoritos: CRUD completo, só do dono.
create policy "favoritos: dono lê os próprios"
  on public.favoritos for select to authenticated
  using (auth.uid() = user_id);
create policy "favoritos: dono cria os próprios"
  on public.favoritos for insert to authenticated
  with check (auth.uid() = user_id);
create policy "favoritos: dono remove os próprios"
  on public.favoritos for delete to authenticated
  using (auth.uid() = user_id);

-- alertas: CRUD completo, só do dono.
create policy "alertas: dono lê os próprios"
  on public.alertas for select to authenticated
  using (auth.uid() = user_id);
create policy "alertas: dono cria os próprios"
  on public.alertas for insert to authenticated
  with check (auth.uid() = user_id);
create policy "alertas: dono edita os próprios"
  on public.alertas for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
create policy "alertas: dono remove os próprios"
  on public.alertas for delete to authenticated
  using (auth.uid() = user_id);

-- adicoes_usuario: só do dono, e o usuário nunca se auto-aprova:
-- insert/update só valem com status pendente.
create policy "adicoes: dono lê as próprias"
  on public.adicoes_usuario for select to authenticated
  using (auth.uid() = user_id);
create policy "adicoes: dono cria pendente"
  on public.adicoes_usuario for insert to authenticated
  with check (auth.uid() = user_id and status = 'pendente');
create policy "adicoes: dono edita enquanto pendente"
  on public.adicoes_usuario for update to authenticated
  using (auth.uid() = user_id and status = 'pendente')
  with check (auth.uid() = user_id and status = 'pendente');
create policy "adicoes: dono remove as próprias"
  on public.adicoes_usuario for delete to authenticated
  using (auth.uid() = user_id);

-- cupons_sugeridos: público lê só aprovado; dono lê os próprios em qualquer
-- status, cria e edita só como pendente (aprovar é da curadoria).
create policy "cupons: público lê aprovados"
  on public.cupons_sugeridos for select to anon, authenticated
  using (status = 'aprovado');
create policy "cupons: dono lê os próprios"
  on public.cupons_sugeridos for select to authenticated
  using (auth.uid() = user_id);
create policy "cupons: dono sugere pendente"
  on public.cupons_sugeridos for insert to authenticated
  with check (auth.uid() = user_id and status = 'pendente');
create policy "cupons: dono edita enquanto pendente"
  on public.cupons_sugeridos for update to authenticated
  using (auth.uid() = user_id and status = 'pendente')
  with check (auth.uid() = user_id and status = 'pendente');
create policy "cupons: dono remove os próprios pendentes"
  on public.cupons_sugeridos for delete to authenticated
  using (auth.uid() = user_id and status = 'pendente');
