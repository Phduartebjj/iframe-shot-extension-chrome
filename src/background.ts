// Service worker: o "cérebro" da extensão.
// 1) injeta o content script em todos os frames da aba;
// 2) escolhe a área (automática ou clicada);
// 3) rola a área pedaço por pedaço e tira um print da aba a cada passo;
// 4) recorta só a área de cada print e cola tudo em uma ou mais imagens.

import type { BgMessage, CaptureOptions, ShotApi, TargetInfo } from './types';
import { saveCapture } from './storage';

/** Altura máxima de cada imagem final (px). Canvas muito alto falha no Chrome. */
const MAX_IMAGE_HEIGHT = 15000;
/** Limite de segurança de prints por captura. */
const MAX_SHOTS = 300;

let busy = false;
/** Captura no modo "escolher área" esperando o clique. */
let pendingPick: { tabId: number; token: string; options: CaptureOptions } | null = null;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Ajudantes para chamar funções do content script num frame específico.
// executeScript roda a função no mesmo "mundo isolado" do content script,
// então ela enxerga window.__iframeShot.
// ---------------------------------------------------------------------------
async function inject(tabId: number): Promise<void> {
  await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['content.js'] });
}

async function callInFrame<A extends unknown[], R>(
  tabId: number,
  frameId: number,
  fn: (...args: A) => R | Promise<R>,
  ...args: A
): Promise<Awaited<R>> {
  const [res] = await chrome.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    func: fn as (...a: unknown[]) => unknown,
    args,
  });
  if (!res) throw new Error('Não consegui falar com o frame.');
  return res.result as Awaited<R>;
}

async function callInAllFrames<A extends unknown[], R>(
  tabId: number,
  fn: (...args: A) => R,
  ...args: A
): Promise<Array<{ frameId: number; result: R }>> {
  const res = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: fn as (...a: unknown[]) => unknown,
    args,
  });
  return res.map((r) => ({ frameId: r.frameId, result: r.result as R }));
}

// Atenção: as funções passadas para callInFrame/callInAllFrames são copiadas
// para dentro da página. Elas não podem usar variáveis daqui de fora, só os
// argumentos. Por isso repetimos `window.__iframeShot` em cada uma.

// ---------------------------------------------------------------------------
// Feedback no ícone da extensão.
// ---------------------------------------------------------------------------
async function badge(tabId: number, text: string, color = '#ff9900') {
  await chrome.action.setBadgeBackgroundColor({ tabId, color });
  await chrome.action.setBadgeText({ tabId, text });
}

// ---------------------------------------------------------------------------
// Fluxos de início
// ---------------------------------------------------------------------------
async function startAuto(tabId: number, options: CaptureOptions) {
  await inject(tabId);
  const results = await callInAllFrames(tabId, () =>
    (window as unknown as { __iframeShot: ShotApi }).__iframeShot.findCandidate(),
  );
  const best = results
    .filter((r) => r.result)
    .sort((a, b) => b.result!.score - a.result!.score)[0];
  if (!best) throw new Error('Não achei nenhuma área com rolagem nesta página.');
  console.log('[iframe-shot] área escolhida no frame', best.frameId, best.result);
  await capture(tabId, best.frameId, true, options);
}

async function startPick(tabId: number, options: CaptureOptions) {
  await inject(tabId);
  const token = crypto.randomUUID();
  pendingPick = { tabId, token, options };
  await callInAllFrames(
    tabId,
    (t: string) => (window as unknown as { __iframeShot: ShotApi }).__iframeShot.startPicker(t),
    token,
  );
  await badge(tabId, 'clique');
}

async function stopAllPickers(tabId: number) {
  await callInAllFrames(tabId, () =>
    (window as unknown as { __iframeShot: ShotApi }).__iframeShot.stopPicker(),
  ).catch(() => undefined);
}

// ---------------------------------------------------------------------------
// A captura em si
// ---------------------------------------------------------------------------
async function capture(tabId: number, frameId: number, useCandidate: boolean, options: CaptureOptions) {
  const tab = await chrome.tabs.get(tabId);
  const token = crypto.randomUUID();
  // Todos os frames precisam saber a "senha" para responder às perguntas de
  // posição (postMessage) que o frame alvo vai fazer.
  await callInAllFrames(
    tabId,
    (t: string) => (window as unknown as { __iframeShot: ShotApi }).__iframeShot.setToken(t),
    token,
  );

  const info = await callInFrame(
    tabId,
    frameId,
    (t: string, auto: boolean) => (window as unknown as { __iframeShot: ShotApi }).__iframeShot.prepare(t, auto),
    token,
    useCandidate,
  );
  if (!info) throw new Error('A área escolhida não foi encontrada.');
  let target: TargetInfo = info;

  const scrollTo = (y: number) =>
    callInFrame(tabId, frameId, (v: number) => (window as unknown as { __iframeShot: ShotApi }).__iframeShot.scrollTo(v), y);
  const locate = () =>
    callInFrame(tabId, frameId, () => (window as unknown as { __iframeShot: ShotApi }).__iframeShot.locate());
  // Largura da aba em pixels CSS, para converter para pixels da imagem.
  const getTabWidth = () => callInFrame(tabId, 0, () => window.innerWidth);
  let tabWidth = await getTabWidth();

  let pos = 0; // posição de rolagem atual: é daqui que a captura continua depois de uma pausa

  /**
   * Tira um print só quando a aba está visível. Se a pessoa trocou de aba ou
   * minimizou a janela, pausa; quando ela volta, rola de novo até `pos` e
   * continua de onde parou.
   */
  async function safeGrab() {
    for (;;) {
      if (await waitUntilVisible(tabId)) {
        // Voltou de uma pausa: a pessoa pode ter rolado ou redimensionado a janela.
        await scrollTo(pos);
        target = (await locate()) ?? target;
        tabWidth = await getTabWidth();
        await sleep(options.delayMs);
      }
      const shot = await grab(tab.windowId, target, tabWidth);
      // Confere de novo: se a aba sumiu durante o print, ele não vale.
      if (await isVisible(tabId)) return shot;
      shot.bitmap.close();
    }
  }

  const pieces: ImageBitmap[] = [];
  let failure: Error | null = null;
  try {
    pos = await scrollTo(0);
    let first = true;
    for (let i = 0; i < MAX_SHOTS; i++) {
      await badge(tabId, String(i + 1));
      await sleep(options.delayMs); // espera desenhar + respeita o limite de 2 prints/s
      const shot = await safeGrab();

      pieces.push(shot.bitmap);
      if (first && options.hideFixed) {
        // Cabeçalhos fixos apareceriam repetidos em todo pedaço: some com eles depois do 1º print.
        await callInFrame(tabId, frameId, () => (window as unknown as { __iframeShot: ShotApi }).__iframeShot.hideFixed());
      }
      first = false;

      // Rola uma "tela" da área para baixo.
      const step = target.clientHeight;
      const next = await scrollTo(pos + step);
      const moved = next - pos;
      if (moved <= 0) break; // chegou no fim

      if (moved < step) {
        // Último pedaço: a área andou menos que uma tela; só a parte de baixo é nova.
        pos = next;
        await sleep(options.delayMs);
        const last = await safeGrab();
        const keep = Math.min(last.bitmap.height, Math.round(moved * last.scale));
        const cut = await createImageBitmap(last.bitmap, 0, last.bitmap.height - keep, last.bitmap.width, keep);
        last.bitmap.close();
        pieces.push(cut);
        break;
      }
      pos = next;
    }
  } catch (err) {
    // Aba fechada, página trocada, pausa longa demais...: se já temos pedaços,
    // salvamos o que deu para capturar em vez de perder tudo.
    if (!pieces.length) throw err;
    failure = err as Error;
    console.warn('[iframe-shot] captura interrompida, salvando o que já foi capturado:', err);
  } finally {
    await callInFrame(tabId, frameId, () => (window as unknown as { __iframeShot: ShotApi }).__iframeShot.restore()).catch(
      () => undefined,
    );
  }

  await badge(tabId, '...').catch(() => undefined);
  const images = await stitch(pieces);
  const id = crypto.randomUUID();
  const title = (tab.title ?? '') + (failure ? ' (incompleta)' : '');
  await saveCapture({ id, createdAt: Date.now(), pageTitle: title, pageUrl: tab.url ?? '', images });
  await badge(tabId, failure ? '!' : 'ok', failure ? '#d13212' : '#1d8102').catch(() => undefined);
  await chrome.tabs.create({ url: chrome.runtime.getURL(`result.html?id=${id}`), windowId: tab.windowId });
}

/** A aba está na frente da janela, e a janela não está minimizada? */
async function isVisible(tabId: number): Promise<boolean> {
  const tab = await chrome.tabs.get(tabId); // dá erro se a aba foi fechada
  if (!tab.active) return false;
  const win = await chrome.windows.get(tab.windowId);
  return win.state !== 'minimized';
}

/** Máximo de tempo pausado antes de desistir e salvar o que tem. */
const MAX_PAUSE_MS = 30 * 60 * 1000;

/** Espera a aba voltar a ficar visível. Retorna true se precisou pausar. */
async function waitUntilVisible(tabId: number): Promise<boolean> {
  if (await isVisible(tabId)) return false;
  await badge(tabId, '||', '#545b64');
  const start = Date.now();
  while (!(await isVisible(tabId))) {
    if (Date.now() - start > MAX_PAUSE_MS) throw new Error('A captura ficou pausada por mais de 30 minutos.');
    await sleep(500); // as chamadas à API a cada 0,5 s também mantêm o service worker vivo
  }
  return true;
}

/** Tira um print da aba visível e recorta só a área escolhida. */
async function grab(windowId: number, info: TargetInfo, tabWidth: number) {
  const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
  const full = await createImageBitmap(await (await fetch(dataUrl)).blob());
  // scale = pixels da imagem por pixel CSS (zoom do navegador + tela de alta resolução).
  const scale = full.width / tabWidth;
  const r = info.rectInTab;
  const sx = Math.round(r.x * scale);
  const sy = Math.round(r.y * scale);
  const sw = Math.min(Math.round(r.width * scale), full.width - sx);
  const sh = Math.min(Math.round(r.height * scale), full.height - sy);
  const bitmap = await createImageBitmap(full, sx, sy, sw, sh);
  full.close();
  return { bitmap, scale };
}

/** Cola os pedaços um embaixo do outro, quebrando em várias imagens se ficar alto demais. */
async function stitch(pieces: ImageBitmap[]): Promise<Blob[]> {
  const groups: ImageBitmap[][] = [[]];
  let h = 0;
  for (const p of pieces) {
    if (h + p.height > MAX_IMAGE_HEIGHT && groups[groups.length - 1].length) {
      groups.push([]);
      h = 0;
    }
    groups[groups.length - 1].push(p);
    h += p.height;
  }

  const blobs: Blob[] = [];
  for (const g of groups) {
    const width = Math.max(...g.map((p) => p.width));
    const height = g.reduce((s, p) => s + p.height, 0);
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d')!;
    let y = 0;
    for (const p of g) {
      ctx.drawImage(p, 0, y);
      y += p.height;
      p.close();
    }
    blobs.push(await canvas.convertToBlob({ type: 'image/png' }));
  }
  return blobs;
}

// ---------------------------------------------------------------------------
// Mensagens do popup e do content script
// ---------------------------------------------------------------------------
async function run(tabId: number, job: () => Promise<void>) {
  if (busy) throw new Error('Já existe uma captura em andamento.');
  busy = true;
  try {
    await job();
  } catch (err) {
    await badge(tabId, 'erro', '#d13212');
    console.error('[iframe-shot]', err);
    throw err;
  } finally {
    busy = false;
  }
}

chrome.runtime.onMessage.addListener((msg: BgMessage, sender, sendResponse) => {
  (async () => {
    if (msg.type === 'start-auto' || msg.type === 'start-pick') {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) throw new Error('Nenhuma aba ativa.');
      const tabId = tab.id;
      await chrome.action.setBadgeText({ tabId, text: '' });
      if (msg.type === 'start-auto') {
        // Não espera terminar: o popup fecha sozinho.
        run(tabId, () => startAuto(tabId, msg.options)).catch(() => undefined);
      } else {
        await startPick(tabId, msg.options);
      }
      return;
    }

    if (msg.type === 'picked' && pendingPick && msg.token === pendingPick.token && sender.tab?.id === pendingPick.tabId) {
      const { tabId, options } = pendingPick;
      pendingPick = null;
      await stopAllPickers(tabId);
      run(tabId, () => capture(tabId, sender.frameId ?? 0, false, options)).catch(() => undefined);
      return;
    }

    if (msg.type === 'pick-cancelled' && pendingPick && msg.token === pendingPick.token) {
      const { tabId } = pendingPick;
      pendingPick = null;
      await stopAllPickers(tabId);
      await chrome.action.setBadgeText({ tabId, text: '' });
    }
  })()
    .then(() => sendResponse({ ok: true }))
    .catch((err: Error) => sendResponse({ ok: false, error: err.message }));
  return true; // resposta assíncrona
});

// Usado só nos testes automáticos.
(globalThis as unknown as { __test: unknown }).__test = { startAuto, startPick, capture };
