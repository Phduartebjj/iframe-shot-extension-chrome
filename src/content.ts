// Content script: roda DENTRO de cada frame da página (inclusive iframes de
// outros domínios, porque a extensão tem permissão em <all_urls>).
// Ele não tira print: só acha a área rolável, rola e diz onde ela está.

import type { Candidate, Rect, ShotApi, TargetInfo } from './types';

declare global {
  interface Window {
    __iframeShot?: ShotApi;
  }
}

const MSG_REQ = 'iframe-shot:offset-req';
const MSG_RES = 'iframe-shot:offset-res';

// O background injeta este arquivo várias vezes; só inicializa uma vez por frame.
if (!window.__iframeShot) {
  let target: Element | null = null; // elemento que vamos rolar
  let picked: Element | null = null; // elemento clicado no modo "escolher área"
  let token = ''; // senha da captura atual (ignora mensagens de outros sites)
  const restoreFns: Array<() => void> = [];

  // ---------------------------------------------------------------------------
  // Shadow DOM: alguns sites colocam partes da página dentro de "componentes"
  // (shadow roots) que querySelectorAll não enxerga. chrome.dom.openOrClosedShadowRoot
  // deixa a extensão entrar até nos fechados.
  // ---------------------------------------------------------------------------
  function shadowOf(el: Element): ShadowRoot | null {
    try {
      return (chrome.dom?.openOrClosedShadowRoot?.(el as HTMLElement) as ShadowRoot | null) ?? el.shadowRoot;
    } catch {
      return el.shadowRoot;
    }
  }

  /** Todos os elementos da página, inclusive os de dentro de shadow roots. */
  function allElements(root: Document | ShadowRoot = document): Element[] {
    const out: Element[] = [];
    root.querySelectorAll('*').forEach((el) => {
      out.push(el);
      const sr = shadowOf(el);
      if (sr) out.push(...allElements(sr));
    });
    return out;
  }

  /** Pai do elemento, atravessando a fronteira do shadow DOM. */
  function parentOf(el: Element): Element | null {
    if (el.parentElement) return el.parentElement;
    const root = el.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  }

  /** O elemento rola de verdade na vertical? */
  function isScrollable(el: Element): boolean {
    if (el.scrollHeight <= el.clientHeight + 10) return false;
    if (el === document.scrollingElement) return true;
    const overflowY = getComputedStyle(el).overflowY;
    return overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay';
  }

  /** Parte do elemento que aparece na tela, em coordenadas deste frame. */
  function visibleRect(el: Element): Rect {
    if (el === document.scrollingElement) {
      const vw = document.documentElement.clientWidth || window.innerWidth;
      const vh = document.documentElement.clientHeight || window.innerHeight;
      return { x: 0, y: 0, width: vw, height: vh };
    }
    const r = el.getBoundingClientRect();
    // clientLeft/clientTop = bordas; clientWidth/Height excluem a barra de rolagem.
    const x = r.left + el.clientLeft;
    const y = r.top + el.clientTop;
    const left = Math.max(0, x);
    const top = Math.max(0, y);
    const right = Math.min(window.innerWidth, x + el.clientWidth);
    const bottom = Math.min(window.innerHeight, y + el.clientHeight);
    return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
  }

  /** Procura neste frame o maior elemento rolável visível. */
  function findBest(): { el: Element; score: number } | null {
    const all: Element[] = [];
    if (document.scrollingElement) all.push(document.scrollingElement);
    all.push(...allElements().filter((el) => el !== document.documentElement && el !== document.body));

    let best: { el: Element; score: number } | null = null;
    for (const el of all) {
      if (!isScrollable(el)) continue;
      const vr = visibleRect(el);
      const area = vr.width * vr.height;
      if (area < 150 * 150) continue; // ignora caixinhas pequenas (menus, etc.)
      // Área visível pesa mais; quanto mais conteúdo escondido, melhor.
      const hidden = el.scrollHeight - el.clientHeight;
      const score = area * (1 + Math.min(hidden, 20000) / 2000);
      if (!best || score > best.score) best = { el, score };
    }
    return best;
  }

  /** `outer` contém `inner`, mesmo que `inner` esteja dentro de um shadow root? */
  function containsDeep(outer: Element, inner: Element): boolean {
    for (let el: Element | null = inner; el; el = parentOf(el)) if (el === outer) return true;
    return false;
  }

  /** Sobe a partir do elemento clicado até achar algo que rola. */
  function scrollableAncestor(el: Element | null): Element | null {
    while (el && el !== document.documentElement) {
      if (isScrollable(el)) return el;
      el = parentOf(el);
    }
    const root = document.scrollingElement;
    return root && isScrollable(root) ? root : null;
  }

  // ---------------------------------------------------------------------------
  // Posição do frame dentro da aba.
  // Um iframe de outro domínio não consegue ler window.frameElement. Então ele
  // pergunta ao frame pai via postMessage: "onde eu estou?". O pai (que também
  // tem este script) acha o <iframe> cujo contentWindow mandou a mensagem, soma
  // a posição dele e, se não for o topo, pergunta ao avô, e assim por diante.
  // ---------------------------------------------------------------------------
  const pending = new Map<string, (p: { x: number; y: number }) => void>();

  function offsetInTab(): Promise<{ x: number; y: number }> {
    if (window === window.top) return Promise.resolve({ x: 0, y: 0 });
    return new Promise((resolve, reject) => {
      const id = Math.random().toString(36).slice(2);
      pending.set(id, resolve);
      window.parent.postMessage({ type: MSG_REQ, id, token }, '*');
      setTimeout(() => {
        if (pending.delete(id)) reject(new Error('O frame pai não respondeu.'));
      }, 3000);
    });
  }

  window.addEventListener('message', (e: MessageEvent) => {
    const data = e.data;
    if (!data || typeof data !== 'object' || !token || data.token !== token) return;

    if (data.type === MSG_RES && e.source === window.parent) {
      pending.get(data.id)?.({ x: data.x, y: data.y });
      pending.delete(data.id);
      return;
    }

    if (data.type === MSG_REQ) {
      const frames = allElements().filter(
        (el) => el.tagName === 'IFRAME' || el.tagName === 'FRAME',
      ) as HTMLIFrameElement[];
      const frameEl = frames.find((f) => f.contentWindow === e.source);
      if (!frameEl) return;
      const r = frameEl.getBoundingClientRect();
      const cs = getComputedStyle(frameEl);
      const x = r.left + frameEl.clientLeft + parseFloat(cs.paddingLeft);
      const y = r.top + frameEl.clientTop + parseFloat(cs.paddingTop);
      offsetInTab()
        .then((mine) => {
          (e.source as Window).postMessage({ type: MSG_RES, id: data.id, token, x: x + mine.x, y: y + mine.y }, '*');
        })
        .catch(() => undefined);
    }
  });

  // ---------------------------------------------------------------------------
  // Modo "escolher área": destaca o que está embaixo do mouse; clique escolhe.
  // ---------------------------------------------------------------------------
  let overlay: HTMLDivElement | null = null;
  let hovered: Element | null = null;

  function onMove(e: MouseEvent) {
    // composedPath()[0] é o elemento real, mesmo dentro de shadow DOM.
    const el = scrollableAncestor((e.composedPath()[0] as Element) ?? (e.target as Element));
    hovered = el;
    if (!overlay) return;
    if (!el) {
      overlay.style.display = 'none';
      return;
    }
    const r = visibleRect(el);
    Object.assign(overlay.style, {
      display: 'block',
      left: `${r.x}px`,
      top: `${r.y}px`,
      width: `${r.width}px`,
      height: `${r.height}px`,
    });
  }

  function onClick(e: MouseEvent) {
    if (!hovered) return;
    e.preventDefault();
    e.stopPropagation();
    picked = hovered;
    const t = token;
    api.stopPicker();
    chrome.runtime.sendMessage({ type: 'picked', token: t });
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      const t = token;
      api.stopPicker();
      chrome.runtime.sendMessage({ type: 'pick-cancelled', token: t });
    }
  }

  const api: ShotApi = {
    setToken(t: string) {
      token = t;
    },

    findCandidate(): Candidate | null {
      const best = findBest();
      if (!best) return null;
      return {
        score: best.score,
        scrollHeight: best.el.scrollHeight,
        clientHeight: best.el.clientHeight,
        url: location.href,
      };
    },

    startPicker(t: string) {
      token = t;
      picked = null;
      overlay = document.createElement('div');
      Object.assign(overlay.style, {
        position: 'fixed',
        zIndex: '2147483647',
        pointerEvents: 'none',
        border: '3px solid #ff9900',
        background: 'rgba(255,153,0,0.15)',
        boxSizing: 'border-box',
        display: 'none',
      });
      document.documentElement.appendChild(overlay);
      document.addEventListener('mousemove', onMove, true);
      document.addEventListener('click', onClick, true);
      document.addEventListener('keydown', onKey, true);
    },

    stopPicker() {
      overlay?.remove();
      overlay = null;
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
    },

    async prepare(t: string, useCandidate: boolean): Promise<TargetInfo | null> {
      token = t;
      target = useCandidate ? (findBest()?.el ?? null) : picked;
      if (!target) return null;

      // Rolagem "suave" atrapalha: queremos pular direto para a posição.
      const el = target as HTMLElement;
      const old = el.style.scrollBehavior;
      el.style.scrollBehavior = 'auto';
      restoreFns.push(() => (el.style.scrollBehavior = old));
      if (el === document.scrollingElement) {
        const html = document.documentElement;
        const oldHtml = html.style.scrollBehavior;
        html.style.scrollBehavior = 'auto';
        restoreFns.push(() => (html.style.scrollBehavior = oldHtml));
      }

      return api.locate();
    },

    async locate(): Promise<TargetInfo | null> {
      if (!target) return null;
      const offset = await offsetInTab();
      const vr = visibleRect(target);
      return {
        rectInTab: { x: vr.x + offset.x, y: vr.y + offset.y, width: vr.width, height: vr.height },
        clientHeight: vr.height,
        scrollHeight: target.scrollHeight,
        scrollTop: target.scrollTop,
      };
    },

    async scrollTo(y: number): Promise<number> {
      if (!target) return 0;
      target.scrollTop = y;
      // Espera dois quadros para o navegador desenhar a nova posição.
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return target.scrollTop;
    },

    hideFixed() {
      if (!target) return;
      const area = target.getBoundingClientRect();
      allElements().forEach((node) => {
        const el = node as HTMLElement;
        if (el === document.documentElement || el === document.body) return;
        if (el === target || containsDeep(el, target!)) return;
        const pos = getComputedStyle(el).position;
        if (pos !== 'fixed' && pos !== 'sticky') return;
        const r = el.getBoundingClientRect();
        const overlaps = r.right > area.left && r.left < area.right && r.bottom > area.top && r.top < area.bottom;
        if (!overlaps || r.width === 0 || r.height === 0) return;
        const old = el.style.visibility;
        el.style.visibility = 'hidden';
        restoreFns.push(() => (el.style.visibility = old));
      });
    },

    restore() {
      while (restoreFns.length) restoreFns.pop()!();
    },
  };

  window.__iframeShot = api;
}
