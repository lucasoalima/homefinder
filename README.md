# HomeFinder

Agente pessoal de busca de aluguel perto da English Path Dublin (Dún Laoghaire): busca sozinho nos portais, abre os anúncios, extrai preço, endereço, fotos, pets e requisitos, grava sem duplicar e mostra tudo com galeria, mapa, ranking, trajeto real até a escola e e-mail para as imobiliárias.

> Projeto pessoal, para uso próprio. Respeite os termos de uso e o robots.txt de cada portal. O app não contorna login nem CAPTCHA: quando um site exige verificação humana, a fonte é registrada como bloqueada.

## Começo rápido (Windows)

1. Node.js 20+ (testado no 24 LTS).
2. Na pasta do projeto: `npm install`, `npx playwright install chromium`, `copy .env.example .env`, `npm run setup`.
3. Preencha no `.env` o que quiser usar (veja abaixo) e dê dois cliques em **`Iniciar HomeFinder.cmd`** — ele libera a porta 3000, aplica migrações, sobe o servidor e abre o navegador.
4. No app, clique **Buscar imóveis**.

| Variável | Para quê | Obrigatória? |
|---|---|---|
| `FIRECRAWL_API_KEY` | Daft.ie (o site serve desafio Cloudflare a HTTP direto e navegador automatizado) e cópia local das fotos do Daft | Para o Daft, sim |
| `GOOGLE_ROUTES_API_KEY` | Tempo real de trajeto (transporte público e caminhada) | Não — sem ela: "Trajeto não verificado" |
| `GOOGLE_OAUTH_*`, `TOKEN_ENCRYPTION_KEY` | Enviar e-mail pelo Gmail | Não |
| `ANTHROPIC_API_KEY` | Nota visual das fotos e leitura das respostas | Não |
| `TELEGRAM_*` | Avisos no celular | Não |

### Fontes

| Fonte | Situação | Método |
|---|---|---|
| Daft.ie | Funcionando (16 áreas) | Firecrawl → navegador → HTTP |
| MyHome.ie | Conector pronto (15 localidades + Dublin South County) | HTTP → Firecrawl → navegador |
| Rent.ie, Property.ie, Spotahome, HousingAnywhere, Uniplaces | Diagnóstico via `npm run probe` | conector genérico |

### Comandos úteis

```bash
npm test                      # testes (os que usam páginas reais salvas são pulados se elas não existirem)
npm run validate:daft         # validação real do Daft (salva o HTML em data/snapshots/)
npm run validate:myhome       # idem para o MyHome
npm run probe [fonte]         # diagnóstico de cada fonte × método → data/probe-report.md
npm run photos:cache          # guarda as fotos dos anúncios que passam nos critérios
npm run geo                   # localização, estações, paradas e trajeto
npm run samples:clear         # remove os imóveis de exemplo
```

## Checklist para colocar tudo no ar (faça de uma vez)

1. **Instalar e rodar** (obrigatório): Node 20+, depois
   ```bash
   npm install
   npx playwright install chromium
   cp .env.example .env
   npm run setup
   npm run dev                      # http://localhost:3000
   ```
2. **Primeira coleta real** (obrigatório): `npm run probe` e depois `npm run collect` — ou "Buscar agora" no app. Mande o `data/probe-report.md` se algo vier vazio, para ajustar URLs/extratores. Depois: `npm run samples:clear`.
3. **Fotos**: em `/sources`, ligue "Exibir fotos desta fonte" nas fontes em que você quer ver as fotos no app.
4. **Trajeto real** (recomendado): `GOOGLE_ROUTES_API_KEY` no `.env` (Google Cloud, Routes API, faturamento ativado). Rode `npm run geo`.
5. **Gmail** (recomendado): veja "Configurar o Gmail" abaixo (~10 min).
6. **Firecrawl** (opcional): `FIRECRAWL_API_KEY` — só faz falta se uma fonte não responder por HTTP direto nem pelo navegador.
7. **IA** (opcional): `ANTHROPIC_API_KEY` para analisar fotos e extrair dados das respostas das imobiliárias.
8. **Busca automática + avisos** (opcional): `SCHEDULER_ENABLED=1`; Telegram (`TELEGRAM_BOT_TOKEN` do @BotFather e `TELEGRAM_CHAT_ID`) e/ou `NOTIFY_BY_EMAIL=1`. Teste em Ajustes → "Enviar teste".
9. **No iPhone**: com o computador e o celular na mesma rede, `npm run dev -- -H 0.0.0.0` e abra `http://<ip-do-computador>:3000`.

Sem os opcionais o app funciona: e-mails abrem no seu app de e-mail, trajetos ficam "não verificados" e nada é estimado.

### Comandos

```bash
npm test                 # suíte completa (inclui Chromium real)
npm run probe            # diagnóstico de cada fonte × método → data/probe-report.md
npm run collect [fonte]  # coleta + localização + avisos
npm run geo              # localização, estações próximas e trajetos
npm run photos:analyze   # análise visual por IA das fotos pendentes
npm run scheduler        # busca automática sem o servidor web
npm run samples:clear    # remove os imóveis de exemplo
```

## Etapa 5 — inteligência e automação

- **Ranking de adequação** (padrão da lista): preço, trajeto, gatos, tipo/tamanho, disponibilidade perto de 22/02, condições financeiras e aparência. Cada critério mostra nota e motivo no detalhe; pesos ajustáveis em Ajustes. Critério sem dado vale **neutro** (nunca reprova) e o card mostra quantos critérios têm dados ("Adequação 74 · 5/7").
- **Ranking visual** (opcional, IA): notas 0–10 para modernidade, conservação, acabamentos, cozinha, banheiro, luz natural e mobília. Só usa fotos com exibição permitida e não ilustrativas; cômodo ausente fica "—"; não estima idade do prédio; sinaliza fotos promocionais/unidade-modelo. Ordenação "Melhor aparência".
- **Histórico de preço** em gráfico no detalhe.
- **Novidades** (`/changes`): novos que passam nos critérios, quedas/altas de preço, disponibilidade, mudança de política de pets e o que saiu do ar entre favoritos e contatados.
- **Busca agendada** a cada N horas dentro de uma janela de horário, com a cadeia coleta → localização → (fotos) → avisos.
- **Avisos** por Telegram e/ou e-mail: um resumo por busca, sem repetir o que já foi avisado.
- **Respostas das imobiliárias**: cole o e-mail recebido no detalhe do imóvel. O original fica salvo como evidência; com IA, os fatos (emprego, extratos, renda mínima, fiador, documentos, PPS/IRP, gatos, estudantes, depósito, data) são extraídos **somente com citação literal** e só atualizam o imóvel quando você toca "Aplicar". A leitura automática da caixa do Gmail fica preparada para depois (exigiria permissão de leitura).

## Etapa 4 — e-mails para as imobiliárias

"Preparar e-mail" (no card ou no detalhe) gera a mensagem em inglês com os dados do anúncio: empreendimento, unidade, endereço, preço anunciado, chegada em 13/02/2027 e mudança por volta de 22/02/2027. Ela inclui as 6 perguntas financeiras e as demais (gatos, aluguel atual, depósito, taxas, disponibilidade, candidatura remota, mobília, estacionamento), **omitindo o que o anúncio já responde** — a tela de revisão mostra o que foi omitido. O valor das economias nunca é mencionado e nada é anexado.

- **Destinatário**: só vem preenchido com e-mail verificado. Sem ele, a tela mostra telefone, formulário e anúncio original; você cola o e-mail oficial. Depois do primeiro envio, esse endereço fica salvo como contato verificado da imobiliária.
- **Revisão**: assunto, destinatário e texto editáveis; salvar grava o rascunho.
- **Envio**: pelo Gmail (exige marcar "Revisei" a cada envio) ou pelo seu app de e-mail via link mailto — nesse caso você toca "Já enviei" para registrar.
- **Proteções**: dois cliques não enviam duas vezes; mesmo assunto para o mesmo destinatário em 24 h é bloqueado; aviso quando a imobiliária já recebeu e-mail; sugestão de agrupar outros imóveis da mesma imobiliária num único e-mail.
- **Histórico**: cada rascunho, envio e atualização manual ("Resposta recebida", "Visita agendada" etc., com nota) aparece no detalhe do imóvel.

### Configurar o Gmail (uma vez, ~10 min)

1. No Google Cloud Console, crie um projeto e ative a **Gmail API**.
2. Em "OAuth consent screen", escolha **External**, deixe em **Testing** e adicione seu Gmail como usuário de teste.
3. Em "Credentials", crie um **OAuth client ID** do tipo **Web application** com o redirect `http://localhost:3000/api/auth/google/callback`.
4. Preencha no `.env`: `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI` e `TOKEN_ENCRYPTION_KEY`.
5. Em **Ajustes** no app, toque "Conectar Gmail".

Permissão pedida: somente **enviar** (`gmail.send`); o app não lê sua caixa. O token fica criptografado (AES-256-GCM) no banco local. Em modo Testing o Google expira a autorização em cerca de 7 dias: quando isso acontecer, o envio mostra "conecte de novo".

## Etapa 3 — galeria, mapa e trajeto

- **Galeria** no detalhe: deslizar, miniaturas, filtro por cômodo (quando a fonte informa), tela cheia com setas, teclado e gesto, e selos de "unidade-modelo"/"ilustrativa".
- **Mapa** (Leaflet + OpenStreetMap) com alternância Lista/Mapa na tela principal e mapa no detalhe. Localização aproximada aparece com borda tracejada.
- **Localização**: coordenadas do próprio anúncio quando existem; senão, geocodificação via Nominatim (1 req/s, restrita à área de busca, para não confundir com a Monkstown de Cork). A escola é geocodificada tentando o endereço e os dois Eircodes publicados.
- **Transporte próximo** via Overpass (OpenStreetMap): estação de DART/trem/Luas mais próxima em 2 km e número de paradas de ônibus em 400 m. Distâncias em linha reta, nunca convertidas em minutos.
- **Trajeto real** via Google Routes API: transporte público (segunda às 8h15, com caminhada e espera) e caminhada; fica o mais rápido, com o percurso por trecho. Exige uma chave do Google Cloud com faturamento ativado. Sem chave, nada é estimado.
- Ordenação "Menor trajeto até a escola" e filtro de tempo máximo usam esses valores.

## Etapa 2 — coleta automatizada

Cada fonte tem uma cadeia de métodos tentados em ordem até um funcionar, e o que funcionou vira o preferido no resto da execução:

1. **HTTP direto** — grátis e rápido; resolve sites com HTML renderizado no servidor (o Daft se comporta assim).
2. **Firecrawl** — opcional (`FIRECRAWL_API_KEY`). Proxy configurável por fonte em `src/collect/sources.config.ts`: `basic` (padrão) ou `auto`, que deixa o Firecrawl repetir com proxies stealth quando o básico falha, ao custo de até 5 créditos/página. Também faz extração por LLM quando a página não tem dados estruturados.
3. **Navegador real (Playwright)** — Chromium rodando na sua máquina, com a sua conexão; resolve páginas montadas por JavaScript.

Extração, da mais barata para a mais cara: `__NEXT_DATA__` → JSON-LD (schema.org) → links por padrão de URL → LLM do Firecrawl.

Falhas são classificadas separadamente — erro de rede, URL inexistente, desafio anti-bot servido a um método, limite de requisições, exige login, robots.txt, credencial ausente, orçamento — e aparecem em `/sources` e no relatório do `probe`. Um método que recebe desafio anti-bot não encerra a fonte: o próximo método é tentado. Login e URL inexistente encerram (outro método não resolve). `respectRobots` é configurável por fonte.

O Daft tem conector próprio: lê os cards da busca, separa cada tipo de unidade dos empreendimentos (PRS), pagina, e lê a página de detalhe dos anúncios novos (descrição, pets, mobília, disponibilidade). Os demais portais usam o conector genérico configurável.

Na ingestão: upsert por fonte+ID, histórico de preço/disponibilidade/política, união de duplicatas entre fontes (unidades diferentes nunca são unidas; casos incertos ficam marcados para revisão), e anúncio ausente em 3 buscas **completas** vira "removido" (falha parcial não conta).

Fotos: guardadas sempre; exibidas no app quando você liga "Exibir fotos desta fonte" em `/sources`.

## Etapa 1

Funciona de verdade: banco SQLite com migrações, lista com cards, filtros (preço, pets, bairro, tipo, viabilidade financeira, mobília, trajeto, ordenação), busca textual, chips de filtro rápido, favoritar/descartar/restaurar (persistido), contador de novos, página de detalhes com requisitos financeiros (confirmado × desconhecido), evidência da política de pets e histórico.

Ainda **não** existe: rankings, notificações e leitura das respostas (Etapa 5). Os botões dessas funções aparecem desabilitados com a etapa indicada — nada é simulado.

Os 9 imóveis do seed são inventados (ruas como "Example Court", agência "Agência Exemplo"), sem fotos nem e-mails, e marcados como "Exemplo fictício" na interface. Eles passam pelo normalizador real, então exercitam o mesmo caminho que os dados coletados vão usar.

## Arquitetura

Monólito modular em Next.js (App Router). Sem API pública ainda: as páginas são Server Components que leem o banco direto, e as mutações usam Server Actions com validação Zod.

```
src/
  domain/      regras puras e testáveis (sem I/O)
    filters.ts       parse (Zod) + aplicação dos filtros
    eligibility.ts   regras duras do briefing (falta de dado = aviso, não exclusão)
    financial.ts     viabilidade: "compatível" só com confirmação explícita
    pets.ts          classificação 1–4 com trecho de evidência
    normalize.ts     contrato RawListing dos conectores → modelo interno
    dedupe.ts        same / possible / different (nunca une unidades diferentes)
    areas.ts         bairros, variações de grafia, dicas de Eircode
  db/          schema Drizzle, cliente, migrações, seed, registro de fontes
  lib/         repositório (queries), log estruturado, formatação
  components/  UI
  app/         rotas e server actions
drizzle/       migrações SQL versionadas
tests/         Vitest (domínio + repositório em SQLite em memória)
```

### Por que Drizzle e não Prisma

O briefing sugere Prisma. Troquei por Drizzle ORM + better-sqlite3 porque: não depende de binário de engine baixado em tempo de instalação (o Prisma falhou aqui exatamente por isso); o schema é TypeScript puro; as migrações são SQL legível; e a migração para PostgreSQL é trocar `sqlite-core` por `pg-core` e o driver. Se preferir Prisma, a troca fica isolada em `src/db` e `src/lib/repo.ts`.

### Adicionar uma fonte

Uma linha em `src/db/sources.ts` + (na Etapa 2) um conector que implemente a interface de provedor e devolva `RawListing`. Toda fonte começa com `accessStatus: "unknown"` e só é ativada depois de auditar robots.txt e termos.

## Decisões que valem lembrar

- Teto de aluguel é **estritamente menor** (€2.200 é excluído).
- Ausência de informação nunca reprova: vira aviso no card.
- Pets proibidos (categoria 4) saem da lista; "não informado" fica.
- Preço semanal é convertido (×52÷12) e sinalizado como derivado.
- Tempo de trajeto só aparece quando calculado por provedor real; senão, "Trajeto não verificado".
- O site da escola publica dois Eircodes (A96 H5X6 e A96 E8NV); validar na geocodificação da Etapa 3.
