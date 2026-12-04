# ONOOBI Timesheet — 3.0 Multi-Company Workforce Management

**Your Workforce. Your Time. Your Control.** · Powered by ONOOBI Technologies

Plataforma de ponto e gestão de equipes **multiempresa**: cada empresa se cadastra, recebe um **ID da empresa** (ex.: `SW-10482`),
aplica sua própria identidade visual e cadastra seus funcionários. Os dados de cada empresa ficam isolados no banco (RLS por `company_id`).

| Ambiente | Onde | Quem usa |
|---|---|---|
| **ONOOBI Super Admin** | `apps/admin` → `/platform` | equipe ONOOBI (tabela `platform_admins`) |
| **Painel da empresa** | `apps/admin` | proprietário, administradores, gerentes, supervisores |
| **App do funcionário** | `apps/employee` | funcionários (login: ID da empresa + usuário, ou e-mail) |

### Novidades da 3.0 (etapa 1)
- Banco multiempresa (`companies`, `memberships`, `plans`, `platform_settings`, `support_sessions`) — migração `…0005_multitenant.sql`
  preserva todos os dados da StateWide como primeira empresa (`SW-10482`), com cópia em `backup_v2`.
- Cadastro público de empresas (Edge Function `register-company`), aprovação manual ou automática.
- Identidade visual por empresa: logos, cores extraídas do logo, contraste automático (WCAG), estilo dos botões, pré-visualização.
- Funções: owner / admin / manager / supervisor / employee, com permissões ajustáveis.
- Entrega de acesso ao funcionário: senha temporária, QR code, WhatsApp, e-mail, documento de boas-vindas em PDF, reemissão.
- Super Admin: métricas, aprovação/suspensão de empresas, planos configuráveis, acesso de suporte justificado e auditado.
- Assinaturas: planos e limites reais; pagamento online (Stripe) ainda **não** conectado — nenhuma cobrança é simulada.

### Criar o primeiro Super Admin
1. Supabase → Authentication → **Add user** (seu e-mail e senha, "Auto confirm").
2. SQL Editor:
```sql
insert into public.profiles (id, full_name, email, must_change_password)
  select id, 'ONOOBI Technologies', email, false from auth.users where email = 'SEU@EMAIL';
insert into public.platform_admins (user_id) select id from auth.users where email = 'SEU@EMAIL';
```
3. Entre no painel com esse e-mail (sem ID da empresa) → você cai no **ONOOBI Super Admin**.

Recomendado: Authentication → Sign In / Providers → desligar **Allow new users to sign up** (o cadastro passa pela Edge Function).

---

## Documentação da versão anterior (V1/V2)

Sistema de ponto eletrônico com geofencing para equipes que trabalham em vários endereços nos EUA.
São dois aplicativos (React Native/Expo) que compartilham o mesmo banco de dados Supabase e se atualizam em tempo real.
**Cada um roda no Android, no iOS e no navegador** — o site é o mesmo código do app, então tudo o que existe no celular existe na web:

| Sistema | Pasta | Quem usa | Celular | Navegador |
|---|---|---|---|---|
| **StateWide Clock Admin** | `apps/admin` | administradores | Android / iOS | ex.: `admin.suaempresa.com` |
| **StateWide Clock Employee** | `apps/employee` | funcionários | Android / iOS | ex.: `ponto.suaempresa.com` |

---

## 1. Arquitetura

```
statewide-clock/
├── supabase/
│   ├── migrations/          ← banco, regras de negócio, segurança (SQL)
│   │   ├── …0001_schema.sql      tabelas
│   │   ├── …0002_functions.sql   ponto, geofence, correções, relatórios, alertas
│   │   ├── …0003_security.sql    RLS, permissões, storage, realtime
│   │   └── …0004_cron.sql        verificações automáticas a cada 2 min
│   ├── functions/
│   │   ├── admin-users/     ← criação de contas, senha, bloqueio (só admin)
│   │   └── send-push/       ← envia notificações push (Expo)
│   ├── seed_first_admin.sql
│   └── tests/               ← testes SQL ponta a ponta
├── packages/shared/         ← tema, idiomas (en/pt/es), login, cálculo de horas, componentes
├── apps/admin/              ← app administrativo
├── apps/employee/           ← app do funcionário
└── docs/                    ← logotipo e modelo de política de privacidade
```

**Princípio central:** toda regra importante roda **no servidor** (funções PostgreSQL `SECURITY DEFINER`), não no aplicativo:

- `clock_event()` — CLOCK IN / START BREAK / END BREAK / CHANGE JOB SITE / CLOCK OUT. Valida conta ativa, autorização para o local, período da obra, precisão do GPS, raio (fórmula de Haversine), GPS simulado, selfie, ordem dos eventos, duplicidade (chave idempotente por registro) e usa **o relógio do servidor** como horário oficial.
- `report_locations()` — recebe a localização **somente com ponto aberto**; detecta saída da área e saltos impossíveis (> 250 km/h).
- `review_correction()`, `validate_event()`, `admin_close_shift()` — correções sempre criam um **novo** registro; o original nunca é editado nem apagado (bloqueado por trigger) e tudo vai para `audit_log`.
- `hours_daily()` + `packages/shared/src/payroll.ts` — horas trabalhadas, intervalos pagos/não pagos, deslocamento, horas extras (regra semanal de 40 h + diária opcional), valor em USD e custo por projeto.
- `run_monitoring_checks()` (pg_cron) — atrasos, ponto esquecido, jornada acima do limite, GPS indisponível.

Os aplicativos não conseguem gravar diretamente em `shifts`, `time_events` ou `location_pings` (RLS sem política de escrita).

---

## 2. Configuração do Supabase (≈ 20 min)

1. Crie um projeto em <https://supabase.com> (região **East US**).
2. **Desative o cadastro público**: *Authentication → Sign In / Providers → Email* → desligue **Allow new users to sign up**. Assim só o administrador cria contas.
3. Rode as migrations, em ordem, de uma destas formas:
   - **CLI (recomendado):**
     ```bash
     npm i -g supabase
     supabase login
     supabase link --project-ref SEU_PROJECT_REF
     supabase db push
     ```
   - **Ou** cole cada arquivo de `supabase/migrations/` no *SQL Editor*, na ordem numérica.
4. Habilite **pg_cron** em *Database → Extensions* (se ainda não estiver) e rode de novo `…0004_cron.sql`.
5. **Primeiro administrador:** *Authentication → Users → Add user* (e-mail real + senha, marque *Auto Confirm*). Depois edite o e-mail em `supabase/seed_first_admin.sql` e rode no SQL Editor.
6. **Edge Functions:**
   ```bash
   supabase functions deploy admin-users
   supabase functions deploy send-push --no-verify-jwt
   supabase secrets set WEBHOOK_SECRET=uma-senha-longa-aleatoria
   # opcional: domínio usado nos logins dos funcionários (padrão employees.statewideclock.app)
   supabase secrets set EMPLOYEE_LOGIN_DOMAIN=employees.statewideclock.app
   ```
7. **Notificações push:** *Integrations → Database Webhooks → Create a new hook* → tabela `notifications`, evento **Insert**, tipo *Supabase Edge Function* → `send-push`, e adicione o header HTTP `x-webhook-secret` com o mesmo valor de `WEBHOOK_SECRET`.
8. Confirme em *Database → Publications → supabase_realtime* que as tabelas `shifts`, `time_events`, `location_pings`, `notifications`, `correction_requests`, `work_sites` e `site_assignments` estão marcadas (a migration já faz isso).

Os buckets privados `avatars`, `site-photos` e `selfies` são criados pela migration. Imagens são lidas com URLs assinadas de 1 hora.

---

## 3. Google Maps

No Google Cloud Console, ative **Maps SDK for Android** e **Maps SDK for iOS** e crie uma chave restrita aos pacotes
`com.statewide.clock.admin` (Android) e ao bundle id `com.statewide.clock.admin` (iOS). O mapa só é usado no app Admin.
O app do funcionário abre a navegação no Apple Maps / Google Maps do próprio telefone.

---

## 4. Rodar os aplicativos

Requisitos: Node 20+, Android Studio e/ou Xcode (ou uma conta Expo para builds na nuvem).

```bash
npm install                      # na raiz (npm workspaces)
cp .env.example apps/admin/.env  # preencha URL e anon key do Supabase + chave do Maps
cp .env.example apps/employee/.env
cd apps/admin && npx expo install --fix && cd ../employee && npx expo install --fix && cd ../..
```

> ⚠️ **Use um *development build*, não o Expo Go.** Localização em segundo plano, Google Maps com chave própria e push exigem build nativo.

```bash
# Android, com aparelho ligado via USB ou emulador
cd apps/employee && npx expo run:android
cd apps/admin    && npx expo run:android

# iOS (macOS)
cd apps/employee && npx expo run:ios

# Ou na nuvem, gerando APK/IPA para instalar
npm i -g eas-cli && eas login
cd apps/employee && eas init && eas build --profile development --platform android
```

`eas init` grava o `projectId` necessário para os tokens de push (defina também `EAS_PROJECT_ID` no `.env`).
As versões em `package.json` são as do Expo SDK 52; `npx expo install --fix` ajusta tudo para a versão que você tiver instalada. Para subir para um SDK mais novo, use `npx expo install expo@latest --fix`.

## 4b. Versão web (navegador)

Rodar no computador, abrindo no navegador:

```bash
npm run admin:web        # abre http://localhost:8081 com o painel Admin
npm run employee:web     # app do funcionário no navegador
```

Gerar o site para publicar (cria `apps/admin/dist` e `apps/employee/dist`, arquivos estáticos):

```bash
npm run build:web
```

**Publicar** (escolha um; os dois são gratuitos para começar e já servem HTTPS, que o navegador exige para usar o GPS):

- **Render:** envie o projeto para um repositório GitHub → Render → *New → Blueprint* → escolha o repositório. O arquivo `render.yaml` cria os dois sites; preencha as variáveis `EXPO_PUBLIC_…` quando pedir.
- **Vercel:** importe o repositório duas vezes, com *Root Directory* `apps/admin` e depois `apps/employee` (os arquivos `vercel.json` já configuram o build), e cadastre as mesmas variáveis.
- **Netlify / Cloudflare Pages:** build `npm install && npm --workspace apps/admin run build:web`, pasta `apps/admin/dist` (o `_redirects` já está incluído). Repita para `apps/employee`.

Depois aponte seus domínios (ex.: `admin.suaempresa.com` e `ponto.suaempresa.com`).

**Google Maps na web:** na mesma conta do Google Cloud, ative também **Maps JavaScript API**, restrinja a chave aos seus domínios (*HTTP referrers*) e crie um **Map ID** em *Map Management* (variável `EXPO_PUBLIC_GOOGLE_MAPS_MAP_ID`; `DEMO_MAP_ID` serve para testes). A busca de endereço na web usa o Geocoder do próprio Maps JavaScript API.

**O que muda no navegador**

| Recurso | Celular | Navegador |
|---|---|---|
| Login, ponto, intervalos, troca de obra, histórico, correções, relatórios, mapa ao vivo | ✔ | ✔ igual |
| Cerca virtual (geofence) | GPS do aparelho | GPS do navegador (no celular é o mesmo GPS; no computador costuma ser impreciso, então o servidor recusa o ponto se o erro passar do limite configurado) |
| Localização durante a jornada | automática, inclusive com a tela desligada | só enquanto a página estiver aberta; se o funcionário fechar a aba, o admin recebe o alerta “GPS indisponível” |
| Detecção de GPS simulado | Android | não disponível (vale o limite de precisão e a detecção de saltos impossíveis) |
| Notificações | push no celular | aparecem ao vivo na tela enquanto o site está aberto |
| Exportar PDF / Excel / CSV | compartilhar arquivo | download direto (PDF pela janela de impressão → “Salvar como PDF”) |
| Offline | registros criptografados no aparelho | registros guardados no navegador e sincronizados ao reconectar |
| Navegação | abas embaixo | menu lateral em telas largas |

Nenhuma configuração extra é necessária no Supabase: o site usa o mesmo banco, as mesmas regras e as mesmas contas.

---

## 5. Primeiro uso (roteiro de teste)

1. **Admin** → entre com o e-mail do passo 2.5 → *Obras → Adicionar*: “Revere — House 01”, endereço, **Buscar endereço** (ou segure o dedo no mapa), raio 100 m, horário previsto.
2. *Funcionários → Adicionar*: nome, usuário (ex.: `joao.silva`), senha inicial, valor/hora, horário semanal e marque a obra.
3. **Employee** → entre com `joao.silva` + senha inicial → crie a senha definitiva → aceite o aviso de privacidade.
4. Fora do raio, **CLOCK IN** é bloqueado e o app mostra a distância. Dentro, o ponto é registrado; o Admin vê o funcionário no mapa (verde) e recebe a notificação.
5. Teste START/END BREAK, **Change Job Site** (gera “em deslocamento” e exige chegar dentro da área da obra de destino), modo avião (registro fica *pendente de validação* e sincroniza sozinho), solicitação de correção e aprovação, e os relatórios em PDF/Excel/CSV.

---

## 6. Como as regras funcionam

| Tema | Comportamento |
|---|---|
| **Geofence** | Raio por obra: 25/50/100/150/200 m ou personalizado (10–5000 m). CLOCK IN e chegada em nova obra exigem estar dentro do raio **e** com precisão de GPS ≤ limite configurado (padrão 50 m). Verificado no app (para mostrar a distância) **e** no servidor. |
| **Monitoramento** | Só com ponto aberto. Android mostra notificação fixa; iOS mostra o indicador azul. Termina no CLOCK OUT (e o servidor recusa localizações sem jornada aberta). Sair da área **não** encerra o ponto, apenas avisa o admin. |
| **Cores no mapa** | Verde trabalhando · Amarelo intervalo · Azul deslocamento entre obras · Laranja fora da área · Vermelho jornada encerrada · Cinza sem GPS. |
| **Offline** | Registros ficam no aparelho criptografados (AES-256, chave no Keychain/Keystore), sincronizam na ordem ao voltar a internet e entram como **pendentes de validação**. Se o servidor recusar algum, o app abre automaticamente uma solicitação de correção — as horas não somem. |
| **Horas extras** | Padrão FLSA: acima de 40 h na semana × 1,5. Opcional: hora extra diária (ex.: 8 h na Califórnia). Intervalos de até 20 min são pagos (configurável). Deslocamento pago ou não pago (configurável). |
| **Atribuição de dias** | Cada período é contado no dia (fuso da empresa, padrão America/New_York) em que começou. |
| **Custo por projeto** | O custo do dia é rateado entre as obras proporcionalmente às horas pagas; deslocamento conta para a obra de origem. |
| **GPS simulado** | Detectado no Android (`mocked`). O iOS não expõe essa informação; ali valem a verificação de saltos impossíveis e a precisão. |
| **Senhas** | Hash bcrypt pelo Supabase Auth; mínimo 8 caracteres com letras e números; troca obrigatória no primeiro acesso. Funcionário que esquecer a senha toca em “Esqueceu a senha?” e o admin recebe o pedido. |

---

## 7. Testes

```bash
npm test                                   # cálculo de horas extras, fusos e distâncias
PGHOST=... PGUSER=... ./supabase/tests/run_local.sh   # banco completo em um PostgreSQL local
```

O roteiro SQL cobre: geofence (dentro/fora com distância), precisão, obra não autorizada, GPS simulado, duplicidade, máquina de estados, ordem dos registros offline, troca de obra, alertas de saída da área, RLS entre funcionários, correções (com rejeição de horários inválidos), imutabilidade, auditoria, painel e alertas automáticos.

---

## 8. O que ficou para as próximas versões

- **Os apps não foram compilados nem o site foi gerado neste ambiente** (sem acesso à internet para instalar pacotes). O código foi verificado com TypeScript e o banco foi testado em PostgreSQL 16; faça o primeiro build (seção 4) ou `npm run admin:web` (seção 4b) e me envie qualquer erro.
- A selfie é armazenada para conferência visual; não há reconhecimento facial automático.
- Integração direta com folha de pagamento (ADP, Gusto, QuickBooks) e assinatura eletrônica das folhas de ponto.
- Antes de publicar nas lojas: revise a política de privacidade em `docs/PRIVACY_POLICY.md` com um advogado (alguns estados exigem aviso específico de monitoramento por GPS) e preencha os formulários de uso de localização em segundo plano da Apple e do Google.
