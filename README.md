# Iframe Shot

Extensão do Chrome/Edge (Manifest V3, TypeScript) que **rola o conteúdo de dentro de um iframe** e vai tirando prints, juntando tudo numa imagem só (ou em várias, se ficar alto demais). Feita para capturar aulas do AWS Academy no Canvas, mas funciona em qualquer área com rolagem.

## Instalar (sem compilar)

1. Descompacte `iframe-shot-dist.zip` numa pasta fixa (ex.: `C:\Extensoes\iframe-shot`). Não apague a pasta depois.
2. Abra `chrome://extensions` (no Edge: `edge://extensions`).
3. Ligue o **Modo do desenvolvedor** (canto superior direito; no Edge fica na barra lateral).
4. Clique em **Carregar sem compactação** e escolha a pasta (a que tem o `manifest.json`).
5. Fixe o ícone no navegador (ícone de quebra-cabeça → alfinete).

## Usar

1. Abra a aula no Canvas e espere carregar.
2. Clique no ícone da extensão (ou `Alt+Shift+S`).
3. **Capturar área com rolagem**: acha sozinha a maior área rolável (de qualquer iframe).
   **Escolher a área com o mouse**: a área embaixo do mouse fica laranja; clique nela. `Esc` cancela.
4. Não mexa na aba enquanto o número no ícone sobe. No fim abre uma aba com a prévia e o **PDF** (páginas A4) é baixado sozinho. As imagens PNG continuam disponíveis em **Baixar imagens (PNG)**.

**Saiu da aba no meio?** A captura pausa sozinha (o ícone mostra `||`) e continua do mesmo ponto quando você volta para a aba. Isso também vale se você minimizar a janela. Se você fechar a aba ou a página mudar, a extensão salva o que já tinha capturado e marca como "(incompleta)". Dica: arraste a aba para uma janela separada, assim dá para usar o resto do navegador enquanto ela captura.

**Várias janelas:** dá para capturar em mais de uma janela ao mesmo tempo (uma captura por aba). Como o limite de 2 prints por segundo vale para a extensão inteira, cada captura fica mais lenta enquanto as duas rodam juntas.

Dicas: se aparecer conteúdo cortado ou em branco, use a espera "lenta". Vídeo com DRM sai preto (limite do navegador).

## Desenvolver

```bash
npm install
npm run check   # confere os tipos (tsc) e gera dist/
```

Depois de mudar o código: `npm run build` e clique em ↻ na extensão em `chrome://extensions`.

## Como funciona

| Arquivo | Papel |
| --- | --- |
| `src/background.ts` | Service worker. Injeta o content script em **todos os frames**, rola a área, chama `chrome.tabs.captureVisibleTab`, recorta e cola os pedaços num `OffscreenCanvas`. |
| `src/content.ts` | Roda dentro de cada frame. Acha a área rolável, rola, esconde cabeçalhos fixos e descobre a posição do iframe na aba. |
| `src/storage.ts` | Guarda as imagens no IndexedDB (últimas 5 capturas). |
| `src/pdf.ts` | Gera o PDF sem biblioteca: fatia a captura em páginas A4, converte cada fatia em JPEG e escreve os objetos do PDF à mão (filtro `DCTDecode`). |
| `src/popup.ts` / `src/result.ts` | Popup com as opções e a página de resultado com download. |

Pontos interessantes:

- **Iframe de outro domínio**: com `host_permissions: <all_urls>`, a extensão injeta código também nos iframes de outros domínios (`allFrames: true`). Por isso consegue rolar por dentro.
- **Onde o iframe está na tela**: um iframe de outro domínio não pode ler `window.frameElement`. Ele pergunta ao pai via `postMessage`; o pai acha o `<iframe>` pelo `contentWindow`, soma a posição e repassa a pergunta para cima até o topo. Um token aleatório por captura faz o script ignorar mensagens de outros sites.
- **Limite do Chrome**: `captureVisibleTab` aceita no máximo 2 chamadas por segundo, por isso a espera mínima é 0,6 s.
- **Último pedaço**: no fim a área rola menos que uma tela; só a parte nova (de baixo) é aproveitada, então não há partes repetidas.
- **Escala**: a largura do print dividida pela largura da aba dá a escala (zoom do navegador + tela de alta resolução).
- **Pausa ao sair da aba**: antes e depois de cada print o background confere se a aba ainda está ativa e a janela não está minimizada. Se não estiver, espera (checando a cada 0,5 s), e ao voltar rola de novo até a última posição e recalcula onde a área está.
- **Imagem gigante**: canvas muito alto falha, então a cada ~15.000 px começa uma imagem nova.
