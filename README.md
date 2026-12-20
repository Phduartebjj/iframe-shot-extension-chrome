# Iframe Shot

Extensão para **Chrome e Edge** que captura o conteúdo de **dentro de um iframe** (ou de qualquer área com rolagem), rolando sozinha e juntando tudo num **PDF**.

## Para que serve

Muitas plataformas de curso, como o Canvas, mostram as aulas dentro de um *iframe*: uma "janelinha" com rolagem própria dentro da página. As extensões de print de página inteira costumam capturar só a página de fora, e o conteúdo da janelinha fica cortado.

Eu criei a Iframe Shot para salvar esse conteúdo e estudar com calma: revisar, fazer anotações e ler offline. Ela entra no iframe (mesmo que ele seja de outro domínio), rola por dentro, tira um print de cada parte e monta um PDF em páginas A4.

### Por que PDF?

O resultado sai em **PDF** de propósito: é o formato que dá para usar como **fonte no [NotebookLM](https://notebooklm.google.com)** (e em outras ferramentas de IA de estudo). Com o PDF do conteúdo lá, dá para pedir resumos, tirar dúvidas sobre o material e gerar perguntas de revisão. Também fica fácil de ler offline, imprimir ou anotar.

> Use para o seu estudo pessoal. Respeite os direitos autorais e os termos de uso do conteúdo que você captura.

## Exemplo de caso de uso: AWS Academy

Eu estudo pelo **AWS Academy Cloud Foundations**, que roda no Canvas. Cada módulo tem um *Student Guide* que abre dentro de um iframe com rolagem própria, então eu não conseguia salvar nem imprimir o conteúdo inteiro para revisar.

Com a Iframe Shot o fluxo ficou assim:

1. Abro o módulo no Canvas e espero o guia carregar.
2. Clico em **Capturar área com rolagem**. A extensão acha sozinha o iframe do guia e vai rolando e tirando os prints.
3. No fim baixo o PDF do módulo e uso nos meus estudos: leio offline, faço anotações e coloco no NotebookLM para gerar resumos e perguntas de revisão.

Fiz isso para os módulos do curso, um PDF por módulo, só para estudo pessoal. Os PDFs não são compartilhados, porque o material é da AWS.

> Este projeto não tem nenhuma relação com a AWS nem com a Instructure (Canvas). Os nomes são citados só como exemplo de uso.

## Instalação

1. Baixe o `iframe-shot-dist.zip` na página de [Releases](../../releases) e descompacte numa pasta fixa (ex.: `C:\Extensoes\iframe-shot`). Não apague a pasta depois.
2. Abra `chrome://extensions` (no Edge: `edge://extensions`).
3. Ligue o **Modo do desenvolvedor**.
4. Clique em **Carregar sem compactação** e escolha a pasta que tem o `manifest.json`.
5. Fixe o ícone na barra (quebra-cabeça → alfinete).

Para atualizar: descompacte a versão nova na mesma pasta e clique em ↻ na extensão.

## Como usar

1. Abra a página e espere o conteúdo carregar.
2. Clique no ícone da extensão (ou `Alt+Shift+S`) e escolha:
   - **Capturar área com rolagem**: acha sozinha a maior área rolável da página, em qualquer iframe.
   - **Escolher a área com o mouse**: a área embaixo do mouse fica laranja; clique nela. `Esc` cancela.
3. Acompanhe pelo número no ícone. No fim abre uma aba com a prévia e o **PDF** é baixado sozinho. As imagens em PNG ficam no botão **Baixar imagens (PNG)**.

Opções do popup:
- **Esconder cabeçalhos fixos**: evita que um cabeçalho "grudado" apareça repetido em todas as partes.
- **Espera entre prints**: rápida (0,6 s), normal (1 s) ou lenta (2 s). Use a lenta se alguma parte sair em branco.

Durante a captura:
- Se você **trocar de aba ou minimizar a janela**, ela pausa (ícone `||`) e continua do mesmo ponto quando você volta.
- Se você **rolar, redimensionar a janela ou mudar o zoom**, o print afetado é descartado e refeito.
- Se a **aba fechar** ou a página mudar, o que já foi capturado é salvo e marcado como "(incompleta)".
- Dica: arraste a aba para uma **janela separada** e continue usando o navegador na outra.
- Dá para capturar em **várias janelas ao mesmo tempo** (uma captura por aba).

## Limitações

- **Velocidade**: o Chrome permite no máximo 2 prints por segundo por extensão. Com várias capturas ao mesmo tempo, esse limite é dividido entre elas.
- **A aba precisa estar visível** para o print acontecer (por isso a pausa).
- **Conteúdo em slides** (botão "próximo" em vez de rolagem) não é percorrido.
- **Rolagem feita por JavaScript** (sem barra de rolagem de verdade) pode não ser reconhecida.
- **Conteúdo redimensionado com `transform: scale`** pode sair com o recorte um pouco deslocado.
- **Rolagem infinita**: para no limite de 300 prints (o PDF sai marcado como incompleto).
- **Vídeo com DRM** sai preto no print.
- **Iframes `about:blank`/`srcdoc`** não recebem o script.
- **Memória**: todas as partes ficam na memória até o fim; capturas muito longas em telas grandes usam bastante RAM.
- **Corte das páginas do PDF** é por altura, então uma linha de texto pode ficar dividida entre duas páginas.

## Histórico de versões

### 1.5.0
**Corrigido**
- Em capturas longas, ou depois de várias capturas seguidas, o PDF podia sair com as páginas **pretas** (só a primeira página aparecia). O PDF agora é montado com um único canvas reaproveitado página a página, em vez de um canvas por página, o que estourava a memória de canvas do Chrome.
- Se mesmo assim faltar memória, a extensão avisa e mostra o botão **Tentar de novo**, em vez de entregar um PDF preto.
- A junção das imagens também confere se o desenho funcionou.

### 1.4.0
**Corrigido**
- Ao atingir o limite de 300 prints, o PDF agora é marcado como "(incompleta)" em vez de parecer completo.
- Redimensionar a janela ou mudar o zoom no meio não desloca mais os recortes: a área é recalculada antes e depois de cada print.
- Rolar a área durante a captura não estraga mais a imagem: a extensão volta para a posição certa e refaz o print.
- Recarregar a página de resultado não baixa o PDF de novo.
- Iframes e áreas dentro de **shadow DOM** (inclusive fechado) agora são encontrados.

### 1.3.0
**Corrigido**
- Com duas janelas abertas, a captura só funcionava em uma: agora cada aba tem a sua captura.
- O popup avisa se a aba já está capturando, em vez de falhar em silêncio.

**Adicionado**
- Fila de prints compartilhada, para respeitar o limite de 2 prints/s do Chrome com várias capturas ao mesmo tempo.

### 1.2.0
**Adicionado**
- Pausa automática ao trocar de aba ou minimizar a janela, continuando do mesmo ponto.
- Se a aba fechar ou a página mudar, o que já foi capturado é salvo como "(incompleta)".

### 1.1.0
**Adicionado**
- Geração de um **PDF único** (páginas A4) com a captura inteira, baixado automaticamente. O PDF é montado sem bibliotecas.
- As imagens PNG viraram opção secundária.

### 1.0.0
- Primeira versão: captura automática da maior área rolável ou escolha com o mouse, suporte a iframes de outros domínios (inclusive aninhados), opção de esconder cabeçalhos fixos, imagens divididas a cada ~15.000 px.

## Desenvolvimento

Feita com **TypeScript**, **esbuild** e a API de extensões do Chrome (**Manifest V3**).

```bash
npm install
npm run check   # confere os tipos (tsc) e gera a pasta dist/
npm run build   # só gera a dist/
```

Depois carregue a pasta `dist/` em `chrome://extensions`.

### Como funciona

| Arquivo | Papel |
| --- | --- |
| `src/background.ts` | Service worker. Injeta o content script em **todos os frames**, rola a área, chama `chrome.tabs.captureVisibleTab`, recorta e cola os pedaços num `OffscreenCanvas`. |
| `src/content.ts` | Roda dentro de cada frame. Acha a área rolável, rola, esconde cabeçalhos fixos e descobre a posição do iframe na aba. |
| `src/pdf.ts` | Gera o PDF sem biblioteca: fatia a captura em páginas A4 (reaproveitando um único canvas), converte cada fatia em JPEG e escreve os objetos do PDF à mão (filtro `DCTDecode`). |
| `src/storage.ts` | Guarda as imagens no IndexedDB (últimas 5 capturas). |
| `src/popup.ts` / `src/result.ts` | Popup com as opções e página de resultado com download. |

Pontos interessantes:

- **Iframe de outro domínio**: com `host_permissions: <all_urls>`, a extensão injeta código também nos iframes de outros domínios (`allFrames: true`) e consegue rolar por dentro.
- **Onde o iframe está na tela**: um iframe de outro domínio não pode ler `window.frameElement`. Ele pergunta ao pai via `postMessage`; o pai acha o `<iframe>` pelo `contentWindow`, soma a posição e repassa a pergunta para cima até o topo. Um token aleatório por captura faz o script ignorar mensagens de outros sites.
- **Último pedaço**: no fim a área rola menos que uma tela; só a parte nova é aproveitada, então nada sai repetido.
- **Escala**: largura do print ÷ largura da aba = escala (zoom do navegador + tela de alta resolução).
- **Print confiável**: antes e depois de cada print a extensão confere se a aba está visível, a posição de rolagem e onde a área está; se algo mudou, refaz.
- **Imagem gigante**: canvas muito alto falha, então a cada ~15.000 px começa uma imagem nova (o PDF junta tudo).
