import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { makeCanvas } from '../render/render';

export async function openPdf(file: File, maxSide: number, append: (image: ImageData) => void,
  progress: (done: number, all: number) => void): Promise<number> {
  const pdf = await import('pdfjs-dist');
  pdf.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdf.getDocument({ data: new Uint8Array(await file.arrayBuffer()), useSystemFonts: true });
  try {
    const doc = await task.promise;
    let target: HTMLCanvasElement | undefined;
    const all = Math.min(doc.numPages, 80);
    for (let i = 1; i <= all; i++) {
      progress(i - 1, all);
      const page = await doc.getPage(i), base = page.getViewport({ scale: 1 });
      const scale = target ? Math.min(target.width / base.width, target.height / base.height) : maxSide / Math.max(base.width, base.height);
      const view = page.getViewport({ scale });
      const canvas = makeCanvas(Math.max(1, Math.round(view.width)), Math.max(1, Math.round(view.height)));
      await page.render({ canvas, viewport: view, annotationMode: pdf.AnnotationMode.DISABLE }).promise;
      page.cleanup();
      target ??= makeCanvas(canvas.width, canvas.height);
      if (i * target.width * target.height > 28_000_000) { canvas.width = canvas.height = 0; break; }
      const ctx = target.getContext('2d')!;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, target.width, target.height);
      ctx.drawImage(canvas, (target.width - canvas.width) / 2, (target.height - canvas.height) / 2);
      append(ctx.getImageData(0, 0, target.width, target.height));
      canvas.width = canvas.height = 0;
    }
    return doc.numPages;
  } finally { await task.destroy(); }
}
