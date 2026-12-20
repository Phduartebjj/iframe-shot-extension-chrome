// Popup: só lê as opções e manda o background começar.
import type { BgMessage, CaptureOptions } from './types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const msg = $<HTMLParagraphElement>('msg');

async function loadOptions() {
  const saved = (await chrome.storage.local.get('options')).options as CaptureOptions | undefined;
  if (saved) {
    $<HTMLInputElement>('hideFixed').checked = saved.hideFixed;
    $<HTMLSelectElement>('delay').value = String(saved.delayMs);
  }
}

function readOptions(): CaptureOptions {
  return {
    hideFixed: $<HTMLInputElement>('hideFixed').checked,
    delayMs: Number($<HTMLSelectElement>('delay').value),
  };
}

async function send(type: 'start-auto' | 'start-pick') {
  const options = readOptions();
  await chrome.storage.local.set({ options });
  // A aba ativa DESTA janela (a do popup), mesmo com várias janelas abertas.
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    msg.textContent = 'Nenhuma aba ativa.';
    return;
  }
  const res = await chrome.runtime.sendMessage({ type, tabId: tab.id, options } satisfies BgMessage);
  if (!res?.ok) {
    msg.className = '';
    msg.textContent = res?.error ?? 'Algo deu errado.';
    return;
  }
  if (type === 'start-pick') {
    msg.className = 'ok';
    msg.textContent = 'Agora clique na área que quer capturar (Esc cancela).';
    setTimeout(() => window.close(), 1200);
  } else {
    window.close(); // acompanhe pelo número no ícone
  }
}

$('auto').addEventListener('click', () => send('start-auto'));
$('pick').addEventListener('click', () => send('start-pick'));
loadOptions();
