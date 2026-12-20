// Gera um PDF simples, sem biblioteca: cada página A4 recebe uma fatia da
// captura convertida em JPEG. O PDF aceita JPEG "como está" (filtro DCTDecode),
// então basta escrever os objetos do PDF à mão.

const A4_W = 595.28; // largura A4 em pontos (1 pt = 1/72 pol.)
const A4_H = 841.89;
const MARGIN = 20;

/**
 * Prepara o fatiamento das imagens (que estão uma embaixo da outra) em pedaços
 * do tamanho de uma página. Usa UM canvas só, reaproveitado página a página:
 * criar um canvas por página (como na 1.4) estoura o limite de memória de
 * canvas do Chrome em capturas longas, e aí as páginas saem pretas.
 */
async function pageSlicer(images: Blob[]) {
  const bitmaps = await Promise.all(images.map((b) => createImageBitmap(b)));
  const width = Math.max(...bitmaps.map((b) => b.width));
  const totalHeight = bitmaps.reduce((s, b) => s + b.height, 0);
  // Quantos pixels da captura cabem na altura útil de uma página.
  const pxPerPage = Math.floor(width * ((A4_H - 2 * MARGIN) / (A4_W - 2 * MARGIN)));
  const count = Math.ceil(totalHeight / pxPerPage);
  const canvas = document.createElement('canvas');

  /** Desenha a página `index` no canvas e devolve o canvas pronto. */
  function draw(index: number): HTMLCanvasElement {
    const top = index * pxPerPage;
    const h = Math.min(pxPerPage, totalHeight - top);
    canvas.width = width; // mudar o tamanho também limpa o canvas
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('O navegador não conseguiu criar o canvas.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, h);
    // Uma fatia pode pegar o fim de uma imagem e o começo da próxima.
    let imgTop = 0;
    for (const bmp of bitmaps) {
      const imgBottom = imgTop + bmp.height;
      const from = Math.max(top, imgTop);
      const to = Math.min(top + h, imgBottom);
      if (to > from) {
        ctx.drawImage(bmp, 0, from - imgTop, bmp.width, to - from, 0, from - top, bmp.width, to - from);
      }
      imgTop = imgBottom;
    }
    // Conferência: se o Chrome ficou sem memória de canvas, ele "finge" que
    // desenhou e o canvas fica vazio (vira uma página preta no JPEG). O fundo
    // branco garante que um canvas que funcionou nunca é transparente.
    const lost = (ctx as CanvasRenderingContext2D & { isContextLost?: () => boolean }).isContextLost?.();
    if (lost || ctx.getImageData(0, 0, 1, 1).data[3] === 0) {
      throw new Error('Sem memória para gerar o PDF. Feche as outras abas de resultado e clique em "Tentar de novo".');
    }
    return canvas;
  }

  return { count, draw, close: () => bitmaps.forEach((b) => b.close()) };
}

function toJpeg(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? b.arrayBuffer().then((a) => resolve(new Uint8Array(a))) : reject(new Error('Falha no JPEG'))),
      'image/jpeg',
      0.9,
    ),
  );
}

/** Monta o arquivo PDF a partir das imagens da captura. */
export async function buildPdf(images: Blob[], onProgress?: (done: number, total: number) => void): Promise<Blob> {
  const slicer = await pageSlicer(images);
  try {
    return await writePdf(slicer, onProgress);
  } finally {
    slicer.close();
  }
}

async function writePdf(
  slicer: Awaited<ReturnType<typeof pageSlicer>>,
  onProgress?: (done: number, total: number) => void,
): Promise<Blob> {
  const pageCount = slicer.count;
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = []; // posição (em bytes) de cada objeto, para a tabela xref
  let size = 0;
  const write = (data: string | Uint8Array) => {
    const bytes = typeof data === 'string' ? enc.encode(data) : data;
    parts.push(bytes);
    size += bytes.length;
  };
  const startObj = (n: number) => {
    offsets[n] = size;
    write(`${n} 0 obj\n`);
  };

  // Numeração: 1 = catálogo, 2 = lista de páginas, depois 3 objetos por página.
  const pageObj = (i: number) => 3 + i * 3;
  write('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  startObj(1);
  write('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  startObj(2);
  const kids = Array.from({ length: pageCount }, (_, i) => `${pageObj(i)} 0 R`).join(' ');
  write(`<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>\nendobj\n`);

  for (let i = 0; i < pageCount; i++) {
    const canvas = slicer.draw(i);
    const jpeg = await toJpeg(canvas);
    // Lê as medidas agora: na próxima volta o mesmo canvas é redesenhado.
    const canvasW = canvas.width;
    const canvasH = canvas.height;
    const [p, content, img] = [pageObj(i), pageObj(i) + 1, pageObj(i) + 2];

    // Tamanho da imagem na página, mantendo a proporção.
    const w = A4_W - 2 * MARGIN;
    const h = (canvasH * w) / canvasW;
    const y = A4_H - MARGIN - h; // no PDF o eixo Y começa embaixo

    startObj(p);
    write(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_W} ${A4_H}] ` +
        `/Resources << /XObject << /Im0 ${img} 0 R >> >> /Contents ${content} 0 R >>\nendobj\n`,
    );
    const ops = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${MARGIN} ${y.toFixed(2)} cm /Im0 Do Q`;
    startObj(content);
    write(`<< /Length ${ops.length} >>\nstream\n${ops}\nendstream\nendobj\n`);
    startObj(img);
    write(
      `<< /Type /XObject /Subtype /Image /Width ${canvasW} /Height ${canvasH} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
    );
    write(jpeg);
    write('\nendstream\nendobj\n');
    onProgress?.(i + 1, pageCount);
  }

  const total = pageObj(pageCount);
  const xref = size;
  write(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let n = 1; n < total; n++) write(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
  write(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}
