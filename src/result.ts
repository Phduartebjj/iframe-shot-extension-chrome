// Página de resultado: mostra as imagens e oferece download.
import { loadCapture } from './storage';
import { buildPdf } from './pdf';

function fileBase(title: string): string {
  const clean = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '');
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  return `${(clean || 'captura').slice(0, 60)}_${stamp}`;
}

async function main() {
  const id = new URLSearchParams(location.search).get('id');
  const info = document.getElementById('info')!;
  const list = document.getElementById('list')!;
  const capture = id ? await loadCapture(id) : undefined;
  if (!capture) {
    info.textContent = 'Captura não encontrada (só as últimas 5 ficam guardadas).';
    return;
  }

  const base = fileBase(capture.pageTitle);
  const many = capture.images.length > 1;
  const infoText = `${capture.pageTitle} · ${capture.images.length} imagem(ns)`;
  info.textContent = infoText;
  document.title = `Iframe Shot - ${capture.pageTitle}`;

  const links: HTMLAnchorElement[] = [];
  capture.images.forEach((blob, i) => {
    const url = URL.createObjectURL(blob);
    const name = many ? `${base}_parte-${i + 1}.png` : `${base}.png`;

    const fig = document.createElement('figure');
    const cap = document.createElement('figcaption');
    const label = document.createElement('span');
    label.textContent = many ? `Parte ${i + 1} de ${capture.images.length}` : 'Imagem';
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.className = 'btn';
    a.textContent = 'Baixar PNG';
    links.push(a);
    cap.append(label, a);

    const img = document.createElement('img');
    img.src = url;
    img.alt = label.textContent;
    fig.append(cap, img);
    list.append(fig);
  });

  document.getElementById('all')!.addEventListener('click', async () => {
    for (const a of links) {
      a.click();
      await new Promise((r) => setTimeout(r, 300));
    }
  });

  // PDF único com tudo: é gerado e baixado assim que a página abre.
  const pdfBtn = document.getElementById('pdf') as HTMLButtonElement;
  let pdfUrl = '';
  const downloadPdf = () => {
    const a = document.createElement('a');
    a.href = pdfUrl;
    a.download = `${base}.pdf`;
    a.click();
  };
  let generating = false;

  async function generate() {
    if (generating) return;
    if (pdfUrl) return downloadPdf(); // já está pronto: só baixa de novo
    generating = true;
    pdfBtn.disabled = true;
    pdfBtn.textContent = 'Gerando PDF...';
    info.textContent = infoText;
    try {
      const pdf = await buildPdf(capture!.images, (done, total) => {
        pdfBtn.textContent = `Gerando PDF... ${done}/${total}`;
      });
      pdfUrl = URL.createObjectURL(pdf);
      pdfBtn.textContent = 'Baixar PDF de novo';
      // Baixa sozinho só na primeira vez; ao recarregar a página, só pelo botão.
      const key = `pdf-baixado:${capture!.id}`;
      if (!(await chrome.storage.local.get(key))[key]) {
        await chrome.storage.local.set({ [key]: true });
        downloadPdf();
      }
    } catch (err) {
      console.error(err);
      // Nunca entrega um PDF com páginas pretas: mostra o erro e deixa tentar de novo.
      pdfBtn.textContent = 'Tentar de novo';
      info.textContent = `Erro ao gerar o PDF: ${(err as Error).message}`;
    } finally {
      pdfBtn.disabled = false;
      generating = false;
    }
  }

  pdfBtn.addEventListener('click', generate);
  await generate();
}

main();
