# Changelog

This changelog records public product changes. For the authoritative description
of current runtime behavior, see [`docs/CURRENT-STATE.md`](docs/CURRENT-STATE.md).

## [Unreleased] — 2026-12-13 — Resumos das bases restritas para o usuário externo

### Changed

- **Usuário externo** passa a ver, só na ficha municipal, os resumos das bases restritas: CAF (famílias, renda mediana, produtos com 3 ou mais famílias, público prioritário, Pronaf, mão de obra), CAF PJ por tipo, propriedades com exploração pecuária por atividade (ADAPAR), adesão ao SUSAF-PR, agroindústrias e URs do GETEC por projeto. Decisão do Avner (2026-12-13): "No comando, pode aparecer tudo que não for dado pessoal."
- A cópia do externo mora em `externo/` no bucket `datageo-privado` (migration 060 do `c2-parana`, que só soma essa pasta para o externo). Ela tem supressão de célula pequena ("<3") e, depois de uma auditoria de vazamento, sai sem regional, sem estado e sem blocos que somam a um total publicado, para que nenhuma subtração recupere célula suprimida.
- Continuam privados: registros individuais, camadas de pontos (`CAMADAS_PRIVADAS`), contatos do SUSAF, lista de CAF PJ com as famílias sócias e a ficha regional dessas bases.

## [Unreleased] — 2026-11-27 — Conta de serviço no painel de acessos

### Changed

- **Acessos ao DataGeo** (painel do administrador): login de sistema passa a
  aparecer com a lotação "Conta de serviço (sistema)", em vez de "Sem lotação
  no SisPont". É conta de serviço a matrícula de 10 dígitos começando por 99
  (`ehContaDeServico` em `src/datageoAnalytics.js`). A primeira é a
  `9900000001`, usada pelo Ater Digital para espelhar o cadastro da CAF: ela
  lê `caf/<IBGE>.json` e `caf-pj.json` direto do bucket privado e grava uma
  linha `dado_privado` ("Arquivo restrito") por arquivo baixado, com
  `detalhe.origem = ater-digital`. No "Log completo", buscar por
  `ater-digital` lista esses acessos. A conta ainda conta como 1 usuário nos
  KPIs (DAU/WAU/MAU), que são calculados no banco (`datageo_acesso_resumo`,
  repo `c2-parana`).

## [Unreleased] — 2026-11-25 — Resumo da CAF nas fichas

### Changed

- **Agricultura familiar · CAF** (ficha municipal e regional, acesso restrito):
  a seção passa a trazer os produtos pelo nº de famílias que os declaram (15,
  com % das CAF ativas; antes 3), o produto principal de cada família nas cores
  da camada, a condição de posse da terra (proprietário, arrendatário,
  comodatário... pelo imóvel principal, e a área em cada condição), a área
  das famílias (média, mediana, total e faixas), mão de obra familiar e
  contratada, idade e escolaridade do declarante, CAFs vencidas e inativas.
  Posse, área, mão de obra, idade, escolaridade e a lista longa de produtos
  dependem de regerar `caf-municipios.json`: `scripts/build_caf_resumo.py` faz
  isso só com os cadastros que já estão no bucket privado, sem as extrações
  do MDA. Até lá a ficha mostra o que o arquivo atual tem.

## [Unreleased] — 2026-10-23 — URs do GETEC

### Added

- **URs do GETEC (todos os projetos)** (grupo IDR-Paraná, acesso restrito):
  as 639 Unidades de Referência cadastradas no GETEC em 2026, de 24 projetos
  e 23 regionais, com cor por família de projeto. O ponto vem da família na
  CAF (nome do produtor no município, exato ou aproximado) ou das explorações
  pecuárias da ADAPAR; sem nenhum dos dois, a UR fica no centro do município,
  esmaecida (73% têm ponto). A legenda lista cada projeto com UR (Erva-Mate,
  Sericicultura, Maricultura...), num tom da cor da família, e filtra por
  projeto. O tooltip traz projeto, extensionista, origem do
  ponto e se a UR também está numa planilha de programa ou no diagnóstico de
  agroindústrias. Token `Pf` no link compartilhado.
- **Ficha municipal e regional**: seção "Unidades de Referência · GETEC" com o
  total e as barras por projeto.

## [Unreleased] — 2026-10-23 — explorações pecuárias da ADAPAR por atividade

### Added

- **Propriedades com exploração pecuária · ADAPAR** (acesso restrito): chips
  **DAP/CAF / Atividade**, como Tipo/Atividade nas outorgas. A atividade
  (suínos ou aves comerciais, bovinos de leite, corte e leite ou corte,
  subsistência) vem dos cadastros de espécie da ADAPAR de mar/2022 pela mesma
  coordenada; com várias espécies vale a mais específica. Tooltip com a linha
  Atividade. A Declaração de Exploração 2024 da ADAPAR completa quem não tem
  espécie em 2022 (bovinos sem finalidade, aves ou suínos sem porte) e traz
  os bubalinos; ficam ~29% "sem espécie" (ovinos, caprinos e equinos não
  estão em nenhum dos dois cadastros).
- Pontos repetidos (mesma coordenada e mesmos produtores) viram um ponto só,
  com a melhor informação de cada campo; produtores diferentes no mesmo
  ponto continuam separados.
- **Ficha municipal e regional**: nova seção "Exploração pecuária · ADAPAR"
  com o total de propriedades, por atividade e por DAP/CAF (soma dos
  municípios na regional).

## [Unreleased] — 2026-10-16 — atendimentos do SISATER no card do produtor

### Added

- **Prontuário de atendimento · GETEC** (painel da família da CAF, acesso restrito):
  agora traz o histórico do banco do SISATER: nº de atendimentos individuais
  desde 2008, primeiro e último, horas, os cinco anos mais recentes, os três
  últimos atendimentos (data, método, ação, programa e técnico) e o nº de
  eventos coletivos. Soma todos os membros da família. Famílias fora dos
  grupos do ano também ganham a seção. Sai a nota "pendentes da view do banco".

## [Unreleased] — 2026-10-05 — outorgas por atividade, licenciamento do IAT

### Added

- **Outorgas de uso da água (IAT)**: chips **Tipo / Atividade** na linha da
  camada, como os do clima histórico. Atividade = finalidade da outorga
  (criação animal, irrigação, aquicultura, indústria, abastecimento...). A
  ficha municipal e a regional mostram as barras por tipo e por atividade.
- **Licenciamento ambiental (IAT)**, em Ambiente: licenças com validade em
  dia, ao vivo do GeoPR, com chips **Modalidade / Atividade**. A ficha
  municipal e a regional ganham a seção de licenciamento, com barras por
  modalidade e por atividade. Token de link compartilhado `Ia`.

## [Unreleased] — 2026-09-26 — troca de motor: CesiumJS → MapLibre GL JS

### Changed

- O mapa agora roda no **MapLibre GL JS 6.7** em vez do CesiumJS. O motor
  novo (`src/maplibre/engine.js`) fala a mesma língua de câmera do app antigo
  (posição, heading, pitch −90 = nadir), então **links compartilhados antigos
  continuam abrindo** e cenas, voz e HUD seguem com as mesmas APIs. Guia da
  troca, regras e o contrato de camadas em `docs/MIGRACAO_MAPLIBRE.md`.

- **Mapas base sem chave**: Satélite (Esri World Imagery, com rótulos que
  ligam e desligam), OSM e OSM vetorial (OpenFreeMap), em **globo ou mapa 2D**,
  com **relevo 3D opcional**. Os três ficam na seção MAPA BASE da bandeja
  ESTILOS VISUAIS, junto com os chips Rótulos, Globo/2D e Relevo 3D. Links com `map=photoreal`, `bing-aerial`
  ou `bing-labels` abrem no Satélite.

- O app **não precisa mais de `GOOGLE_MAPS_API_KEY` para o mapa**: a chave
  do Google, opcional, só serve à geocodificação de texto livre (busca e voz),
  aos proxies de Places e ao quadro de reserva do Street View no CCTV. O
  `CESIUM_ION_TOKEN` saiu do `.env.example` e do `dev-fresh.sh`, que agora sobe
  sem a chave do Google.

- A atribuição do mapa virou o controle de atribuição do MapLibre (canto
  inferior direito do mapa), com o link **Data attribution** ao lado; os dois
  continuam visíveis na visão limpa e na gravação. O contêiner do mapa passou a
  se chamar `#map`.

### O que continua igual

- Painel de camadas, ficha municipal, busca, tutorial, HUD, estilos de tela
  (CRT, NVG, FLIR, Noir, Snow, bloom, sharpen), detecção, contatos, cenas,
  voz, anotações e links: mesma interface e mesmos atalhos.
- Todas as camadas DataGeo e de contexto, com as mesmas fontes, cores,
  legendas, chips, tooltips e tetos de escala (agora `minzoom`), e o mesmo
  token no link.

### O que mudou (degradações do 3D para o 2D)

- Sem Google Photorealistic 3D Tiles e sem as camadas Bing/ion.
- **Cockpit** virou uma **câmera de perseguição** atrás do alvo, no rumo dele
  (sem cabine presa ao terreno 3D).
- Aeronaves e navios são sempre **ícones** rotacionados pelo rumo: os modelos
  3D glTF e o encaixe no solo saíram (as opções seguem aceitas no link, sem
  efeito).
- **Satélites no ponto subsatélite**, com a órbita projetada no chão; a
  altitude real fica no tooltip e no cartão.
- **CCTV com viewshed no chão**: a cobertura é o polígono onde o cone toca o
  solo, o quadro ao vivo fica num cartão no fim do eixo e a calibração usa dois
  marcadores arrastáveis (base e mira).
- A **altitude do HUD** é a altura acima do nível do mar dada pelo MapLibre,
  sem a correção de geoide que o Cesium fazia.
- Anotações de voz ficam no chão (sem drapeado sobre prédios 3D).

### Removed

- Harnesses de QA que só verificavam o Cesium (piso 3D / floor-hold, datum
  vertical, prewarm de alvo, matriz L9, placas do cockpit 3D, modelos 3D…),
  com a lista e os motivos em `scripts/APOSENTADOS.md`; os demais foram
  portados para o motor (`scripts/lib/qaBrowser.mjs`), inclusive
  `npm run test:track` e `npm run qa:map-source-tray`.
- `tools/cesium-render.*` (render CesiumJS + Google 3D headless).

## [Unreleased] — 2026-09-11

### Changed

- O **HUD agora começa desligado**. Ele é uma leitura sobreposta ao mapa
  (MGRS, GSD, altitude, coleta) e cobria a cartografia antes de alguém pedir;
  a tecla **H** e o toggle em TELA continuam ligando, e um link com `hv=1`
  continua restaurando ligado. A variante segue `tactical`, então ligar o HUD
  cai no visual pretendido.

- As **rodovias municipais saíram da camada Rodovias**: eram buscadas ao vivo no
  Overpass por bbox da câmera (fila serial, espelhos, 429/504) e traziam só
  secondary/tertiary/unclassified. Agora são a camada **Estradas municipais**,
  servida como células estáticas, com as ruas urbanas e as vicinais rurais que
  a consulta antiga não trazia e sem depender de um serviço de terceiros no
  meio da navegação. A camada Rodovias segue com as federais e estaduais.

- A tela de entrada **"Escolha a sua missão" saiu** e deu lugar a um
  **tutorial em 4 passos**: boas-vindas, **Camadas de dados** (onde fica o
  painel, temas, ligar e desligar, camadas que só aparecem com zoom, ficha
  municipal, estado salvo no link) e **Pesquisa de localização** (botão
  LOCALIZAÇÃO, sugestões dos 399 municípios, endereços, tecla P), com os
  **ajustes da tela** (estilos, HUD, visão limpa, atalhos) num último passo
  mais discreto. Cada passo realça o painel real, e dois botões abrem o painel
  de camadas e a busca. O tutorial não liga nenhuma camada; volta a cada
  sessão até marcar "Não mostrar de novo".

### Fixed

- A tecla **B** (e o botão do tutorial) agora deixa o cursor no campo de
  busca: a gaveta de LOCALIZAÇÃO abre com transição e o foco se perdia.

### Added

- Camada **Agroindústrias (cadastro IDR)** (Logística agro, token `N`): 1.267
  pontos do diagnóstico das agroindústrias de 2023 do IDR-Paraná e do cadastro
  do IDR GETEC, casados por nome no município. O hover lista todos os campos do
  diagnóstico e do GETEC, menos CPF, telefone e faturamento. Coordenadas
  digitadas em formatos mistos (graus/minutos/segundos, UTM, decimal sem
  separador) são lidas e checadas contra o município declarado; as que caem
  fora dele vêm marcadas no tooltip.

- Camada **Rotas turísticas** (Logística agro, token `O`): os 85 pontos da Rota
  do Queijo Paranaense e da Rota da Uva e do Vinho, com produtos, experiências
  e contato no hover.

- A camada **Agroindústrias** (SIGSIF/MAPA e serrarias OSM) ganhou tooltip com
  nome, tipo, município e fonte. O tooltip de entidade passou a ficar acima dos
  painéis laterais.

- Camada **Estradas Rurais Conveniadas** (Infraestrutura, token `M` no link):
  os 96 convênios de 2026 da SEAB (SET, preliminar) por cima dos 352 trechos
  protocolados em 2025 e dos 490 da malha automatizada de 2025, cada conjunto
  com seu chip na linha do painel. O hover mostra convênio, município, valores,
  empenho e pagamento; o CNPJ do colaborador fica de fora. Os acentos dos
  convênios vieram perdidos no arquivo recebido e são reconstituídos por
  vocabulário (4 palavras seguem sem reparo).

- As **torres de celular** (camada Conectividade) ganharam tooltip: operadora,
  gerações (2G a 5G), município, outras operadoras na mesma estrutura e
  coordenadas. Passar o mouse também **destaca a área de cobertura**, um anel
  por geração que a torre oferece, nas cores da legenda. É o alcance NOMINAL
  de uma macrocélula rural em cada faixa (5G 1,5 km, 3G 7 km, 4G 9 km, 2G
  15 km), não medição: o levantamento não traz altura, potência nem azimute,
  e o próprio tooltip avisa isso. A mancha cinza continua sendo a área sem 3G+
  medida.

- Nova camada **Rádios ao vivo** (classe Infraestrutura), no modelo do radio.garden:
  cada ponto verde é um município, do tamanho de quantas estações ele tem, e
  clicar abre um player que já sai tocando. As setas zapeiam pela lista do
  estado inteiro, a troca de estação chia um pouco de estática até o áudio
  entrar, e a lista do município marca a que está no ar. Desligar a camada
  para o som.

- A camada de rádios passou a trazer as **rádios comunitárias**: as 286
  instaladas no PR segundo a Anatel entram todas, com a entidade outorgada,
  e ganham nome no ar, stream, contato e endereço quando a pesquisa achou.
  Somam-se as estações do radio.garden (com o stream próprio de cada
  emissora), do Ache Rádios, do Rankeador e do Radio Browser. Rádio sem
  transmissão pela internet aparece **"só no dial"**, com frequência e
  contato; município só com essas fica com o ponto cinza. O **tooltip** e o
  player mostram frequência, telefone, WhatsApp, endereço do estúdio (com link
  para o mapa), site e redes, além dos selos Comunitária e Programa rural.

- Nova camada **Estradas municipais** (classe Infraestrutura): o terceiro nível
  da malha viária, abaixo das federais e estaduais que a camada Rodovias já
  servia. São **394 mil trechos do OpenStreetMap** separados em **urbanas**
  (190 mil ruas de cidade e vila, cinza frio) e **rurais** (204 mil vicinais e
  estradas de terra, cinza quente). A malha vem fatiada em células de 0,25°
  (`public/data/estradas/`, 17,9 MB) e obedece a dois tetos de altura: as
  rurais entram **abaixo de 90 km** — o enquadramento de um município, então
  escolher um município na busca já as liga — e as urbanas **abaixo de 30 km**,
  porque a malha de uma cidade vista de longe é um borrão que come o resto do
  mapa. Dados gerados por `scripts/build_estradas.py` a partir do extrato
  Geofabrik da região Sul.

- Nova camada **CAR · imóveis ativos** (classe Território) e nova seção
  **Estrutura fundiária** na ficha municipal, das mesmas classes de **módulos
  fiscais** (0-4, 4-10, 10-20, 20-50, >50) — o mapa responde *onde* estão os
  imóveis de cada porte e a ficha responde *quanto* eles pesam. São os ~533 mil
  imóveis **ativos** do CAR no PR (pendentes, suspensos e cancelados ficam de
  fora), do WFS público do SICAR.

  No mapa cada divisa é desenhada como linha, colorida e engrossada por classe
  de módulos fiscais, fatiada em células de 0,25° que carregam abaixo de 90 km.
  Na ficha, cada classe ganha duas barras: **% dos imóveis e % da área**, porque
  é a assimetria entre as duas que retrata a estrutura fundiária — "metade dos
  imóveis em 8% da área" é uma informação que nenhuma das duas dá sozinha.

  As divisas saem **generalizadas a 30 m** para caber no Pages, e o CAR é
  **declaratório**: a camada serve para ver onde e de que porte, não para medir
  divisa nem instruir processo. Os números da ficha vêm dos atributos
  declarados, não da geometria simplificada.

- Novo botão **"Aproximar ao município selecionado"** na barra superior. Enquadra
  o município da ficha aberta e **garante que as camadas apareçam nele
  independente da escala**: um município grande (Guarapuava, Pinhão) só cabe na
  tela acima de 90-156 km, justamente onde as estradas municipais e a rede de
  distribuição se escondem para não virar borrão. Enquanto o centro da vista
  está dentro da divisa, esses tetos ficam suspensos; ao sair dela o foco se
  desarma sozinho. O botão fica apagado enquanto nenhum município está
  selecionado.

- Novo botão **"Voltar à visão do Paraná"** na barra superior (ao lado do reset
  de globo): devolve a câmera ao enquadramento do estado inteiro, **norte para
  cima e vista ortogonal**, de qualquer altura, giro ou inclinação.

- Nova camada **Linhas de distribuição** (classe Infraestrutura): a rede de
  média tensão da Copel, 13,8 kV (verde) e 34,5 kV (rosa), com 777 mil trechos
  e ~205 mil km da BDGD/ANEEL (COPEL-DIS 2022-12-31). A rede vem fatiada em
  células de 0,25° (`public/data/distribuicao/`, 14,8 MB) e só aparece com a
  câmera abaixo de 70 km, carregando as 9 células mais próximas do centro da
  vista. Dados gerados por `scripts/build_distribuicao.py` a partir do projeto
  energy; sem unidades consumidoras.

- Nova camada **Conectividade** (classe Infraestrutura), com as duas metades
  que só fazem sentido juntas: **5.803 ERBs** coloridas pela geração mais alta
  (5G/4G/3G/2G, com legenda e contagem na linha do painel) e o **negativo da
  cobertura móvel** — os 132.692 km² do Paraná sem 3G ou superior, que é onde o
  ParanáConectado precisa chegar. A linha do painel carrega a **data do
  levantamento**, porque mapa de cobertura sem data engana mais do que informa.
  Dados gerados por `scripts/build_conectividade.py` a partir do acervo do
  IDR-Paraná sobre o licenciamento ANATEL.

- A ficha municipal passa a mostrar o **VBP por hectare** ao lado da tendência
  de valor: `VBP/ha: R$ 3.399/ha ▲ +14,2% 2024→2025 · 1.510 km²`. O denominador
  é a **área total do município** (IBGE, Censo 2022), e não a área plantada,
  porque metade do VBP do Paraná vem de criações que não declaram área nenhuma
  (avicultura, bovinocultura, suinocultura, pesca) — dividir o VBP total por
  área plantada poria frango e boi sobre hectare de lavoura. Como a área não
  muda entre os dois anos, o percentual é por construção igual ao do valor; o
  que o indicador acrescenta é o **nível**, que é o que permite comparar
  municípios de tamanhos diferentes (Curitiba fica em R$ 297/ha, municípios
  agrícolas intensivos passam de R$ 50 mil/ha).
- `municipios-info.json` ganha `vbpHa` e `areaKm2` para os 399 municípios.

- Nova camada **Precipitação** (classe Clima), irmã da camada de Ventos: as
  duas leem a MESMA grade Open-Meteo (22×15 sobre o Paraná, ~33 km, 30 min) na
  MESMA requisição, então a chuva não custa nenhum acesso a mais que o vento já
  pagava. O campo é desenhado como um manto contínuo por baixo dos riscos de
  vento, com escala violeta→fúcsia escolhida para não colidir com o ciano das
  partículas — inclusive sob daltonismo, que é onde as escalas claras falham.
  Grade seca não pinta nada, e a linha do painel diz "sem chuva" para distinguir
  isso de falha de carregamento. A legenda por classe de intensidade
  (chuvisco/fraca/moderada/forte/muito forte, convenção horária WMO/INMET) vai
  na própria linha do painel.

- A busca da barra LOCALIZAÇÃO agora resolve os 399 municípios do Paraná
  localmente, antes de chamar o geocoder. Digitar parte do nome abre uma lista
  de sugestões (setas ↑/↓, Enter, Esc, clique), tolerante a acento, caixa e
  conectivo — "foz do iguacu" encontra "Foz do Iguaçu" e "sao jorge do oeste"
  encontra "São Jorge d'Oeste". Um código IBGE de 7 dígitos também busca.
- Escolher um município enquadra a câmera na divisa dele e abre a ficha
  municipal completa (IRTC, SEAB/DERAL, IBGE, SINESP, InfoDengue e o resto),
  que antes só abria com um clique no polígono. O que torna isso possível é o
  código IBGE que a busca local devolve: o geocoder devolvia um ponto sem
  identidade e por isso nunca conseguiu abrir a ficha certa.

### Changed

- A camada **Municípios do Paraná** passa a ser o piso da sala de situação:
  entra ATIVA em todo boot, venha o estado de primeira visita, do
  `localStorage` ou de um share link. O operador continua livre para
  desligá-la durante a sessão — o toggle funciona e o desligamento é gravado
  com honestidade no estado durável e no link gerado; apenas o próximo boot
  volta a ligá-la.
- A caixa de busca passou a ser escrita em português ("Buscar município ou
  local...").

## [Unreleased] — 2026-08-24

### Added

- Added honest aircraft identity narration: callsign, operator, registration,
  type, and route come only from selected-contact context, and missing operator,
  route, or type enrichment is named explicitly.
- Added local, publication-compatible copies of the two README PNGs, with source
  records and third-party-license boundaries in `docs/media/README.md`.
- Added regression coverage for aircraft identity narration and optional-key
  loading feedback.

### Changed

- First-run presentation now opens with Detection `DENSE` at 75%, `ELASTIC`
  allocation, Fade 7%, Outside 1%, scope feather 11%, and aircraft 3D models in
  `PROXIMITY`. Stored state and share links still override these baselines.
- The 17 selected README GIFs remain unchanged and are documented separately
  from the two owner-published PNGs.
- Bundled datacenter and dam snapshots now omit contact-oriented fields and
  note values containing email or phone identifiers. Feature geometry, names,
  operator/capacity/river metadata, counts, and ODbL terms are unchanged.
- Public documentation and the L9 release matrix no longer reference non-public
  planning material or repository history.

### Fixed

- A missing optional FIRMS key no longer turns the complete Environmental
  mission into `LOAD FAILED`. The FIRMS row still reports `KEY REQUIRED`, while
  earthquakes continue to load. Real lifecycle and fetch failures retain
  failure priority.
- The mapped-installations layer retries after an unavailable request when it is
  enabled or the camera settles.
- Aircraft trails attach to the rendered aircraft transform and remain near the
  rear center across headings. Parked aircraft do not draw a moving head
  segment.
- Grounded aircraft keep validated floor evidence through temporary terrain
  outages and wait for measured photoreal-surface evidence before a 3D model
  takes over from its billboard.
- Cockpit altitude uses aviation MSL data rather than Cesium render height.

### Security

- Production transitive dependencies resolve to patched DOMPurify and
  protobufjs releases without changing the Cesium version or application APIs.
- Production dependency audit reports no known advisories; remaining audit
  findings are confined to development and QA tooling.

## [Unreleased] — 2026-08-23

### Added

- Added a first-run mission launcher for Contacts, Space Missions,
  Environmental, and manual exploration.
- Added terrain-validity gating and bounded last-known placement for grounded
  aircraft models.

### Changed

- Environmental consistently presents both earthquakes and NASA FIRMS fires,
  with honest optional-key degradation.
- The tracked aircraft trail acceptance bar is visual: roughly rear-center,
  stable across headings, with minor hull overlap allowed and no conspicuous
  top, bottom, or lateral projection.

## [Unreleased] — 2026-08-18 to 2026-08-22

### Added

- Added the four-source Map Source tray, share-link v2 state, cockpit/context
  voice parity, MSL altitude readouts, and close-range tracked aircraft models.
- Added the L9 release-candidate matrix, AIS feed watchdog, voice cost controls,
  satellite classes, and the shared world-overlay host.
- Added deterministic first-run, map-source, floor, overlay, tracking, and
  aircraft-model regression harnesses.

### Changed

- Consolidated world labels, cards, tracked readouts, CCTV thumbnails, cable
  labels, mission labels, and detection presentation under shared allocation and
  lifecycle rules.
- Reduced idle rendering through the render governor and explicit scope mask.
- Improved cockpit layout, context restoration, keyless feed honesty, and
  aircraft 2D/3D handoffs.

### Fixed

- Fixed degenerate depth picks, map-source restore states, route-camera motion,
  bright-ground label readability, grounded display flooring, and cross-layer
  tracking cleanup.
- Fixed stale overlay callbacks, parked-idle render leaks, cable-label sweep
  starvation, and several share-link state conflicts.

## [Unreleased] — 2026-08-02 to 2026-08-16

### Added

- Added Global Context modes, Cockpit briefing surfaces, Radio context,
  satellite mission replay, and real per-class aircraft models with adjacent
  provenance records.
- Added a shared screen-space overlay system with bounded allocation for labels,
  cards, callouts, detection brackets, and selected-object presentation.

### Changed

- Unified right-side product controls and responsive cockpit/map layouts.
- Migrated public-safe neighborhood geometry to DataSF and tightened safe local
  development defaults.
- Improved proxy resilience, annotation outline bounds, CCTV enable pacing,
  contact de-emphasis, and deterministic visual stacking.

## [Unreleased] — July 2026

### Added

- Added live NASA FIRMS fires, optional live TomTom traffic, Caltrans and TfL
  CCTV packs, CCTV viewsheds and direct-manipulation calibration, citywide CCTV
  cards, Natural Earth regions, analyst queries, and voice routing QA.
- Added the end-to-end vertical-datum system for aircraft, vessels, CCTV,
  annotations, trails, and terrain-aware rendering.
- Added aircraft class silhouettes, path-derived display heading, ADSBDB
  enrichment, cached CelesTrak TLE lookup, and next-ISS-pass prediction.

### Fixed

- Fixed elevated-airport aircraft placement, vessel sea-surface placement,
  close-zoom FIRMS anchors, antimeridian region framing, annotation resolution,
  cross-layer tracking ownership, and CCTV projection lifecycle issues.

## [Unreleased] — June 2026

### Added

- Added OpenAI Realtime voice control, scene-aware entity context, viewport image
  grounding, the AI HUD summary, live AIS vessels, infrastructure layers, map
  source switching, free-text navigation, and server-side data proxies.
- Added hybrid map annotations, 3D aircraft, panoptic detection, tracking
  harnesses, and public data attribution.
- Added MIT source licensing, security guidance, contribution guidance, data
  source notices, and third-party asset boundaries.

### Changed

- Removed the experimental AI video-edit style and retained seven deterministic
  visual styles.
- Moved Realtime text-history trimming to the server-side retention policy while
  keeping only the latest viewport image in conversation context.

## [0.7.0] — 2026-02-18

- Added the Bikeshare Pulse layer and panoptic label improvements.
- Improved tracked-item boxes, post-render alignment, and CCTV projection
  quality.
- Removed the experimental shift-drag CCTV calibration interaction.

## [0.6.0] — 2026-02-10

- Added the initial multi-layer 3D globe experience, visual styles, live
  aircraft, satellites, earthquakes, CCTV, traffic, FIRMS, infrastructure, and
  performance controls.
- Added entity inspection, tracking, scenes, keyboard controls, and shareable
  views.

## [0.1.0] — 2026-02-09

- Initial project version.
