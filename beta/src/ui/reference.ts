import type { ReferenceImage } from '../core/project';
import { PICTURE, suggestColors, toHex } from '../io/images';
import { makeCanvas } from '../render/render';
import type { App } from './app';
import { h, toast } from './dom';
import { icon, type IconName } from './icons';

const MAX_BYTES = 24 * 1024 * 1024;
const MAX_PIXELS = 24_000_000;

export async function readBitmap(blob: Blob): Promise<ImageBitmap> {
  if (blob.size > MAX_BYTES) throw new Error('Use a reference image under 24 MB.');
  const image = await createImageBitmap(blob);
  if (image.width * image.height <= MAX_PIXELS) return image;
  image.close();
  throw new Error('Use a reference image under 24 megapixels.');
}

function button(label: string, run: () => void, graphic?: IconName, className = 'btn'): HTMLButtonElement {
  return h('button', { type: 'button', 'aria-label': label, title: label, class: className, onclick: run },
    graphic ? icon(graphic) : label);
}

/** A separate view of one image, with its own camera and explicit color actions. */
export class ReferencePanel {
  private readonly canvas = h('canvas', { class: 'reference-canvas', role: 'img', 'aria-label': 'Reference image' });
  private readonly message = h('p', { class: 'reference-message muted', role: 'status' });
  private readonly viewport = h('div', { class: 'reference-viewport' }, this.canvas, this.message);
  private readonly fileInput = h('input', {
    type: 'file', accept: 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp', 'aria-label': 'Reference image file', hidden: true,
  });
  private readonly add = button('Add Reference Image', () => this.fileInput.click());
  private readonly zoomSelect = h('select', { 'aria-label': 'Reference zoom', onchange: () => this.resetPan() },
    h('option', { value: 1 }, 'Fit'), h('option', { value: 2 }, '2× fit'), h('option', { value: 4 }, '4× fit'));
  private readonly pick = button('Pick color from reference', () => this.setPicking(!this.picking), 'picker', 'icon-btn');
  private readonly suggest = button('Suggest Swatches', () => this.suggestSwatches());
  private readonly remove = button('Remove reference image', () => this.removeImage(), 'trash', 'icon-btn');
  private readonly imageName = h('p', { class: 'reference-name muted small' });
  readonly el = h('aside', { id: 'reference-panel', class: 'reference-panel', 'aria-label': 'Reference', hidden: true });
  private reference?: ReferenceImage;
  private bitmap: ImageBitmap | null = null;
  private loadId = 0;
  private importId = 0;
  private picking = false;
  private pan = { x: 0, y: 0 };
  private drag: { pointer: number; x: number; y: number; panX: number; panY: number } | null = null;

  constructor(private readonly app: App, close: () => void) {
    const title = h('h2', {}, 'Reference');
    this.el.append(
      h('header', { class: 'reference-header' }, title, button('Hide Reference', close, 'close', 'icon-btn')),
      h('div', { class: 'reference-actions row' }, this.add, this.zoomSelect, this.pick, this.suggest, this.remove),
      this.viewport, this.imageName, this.fileInput,
    );
    this.el.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    this.fileInput.addEventListener('change', () => {
      const file = this.fileInput.files?.[0];
      this.fileInput.value = '';
      if (file) void this.importImage(file);
    });
    this.el.addEventListener('dragover', (e) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault(); e.stopPropagation();
      e.dataTransfer.dropEffect = 'copy';
    });
    this.el.addEventListener('drop', (e) => {
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault(); e.stopPropagation();
      document.body.classList.remove('dropping');
      void this.importImage([...e.dataTransfer.files].find((file) => PICTURE.test(file.name)) ?? e.dataTransfer.files[0]!);
    });
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.bitmap || e.button !== 0 || this.drag) return;
      if (this.picking) { this.pickPixel(e); return; }
      if (this.zoomSelect.value === '1') return;
      this.canvas.setPointerCapture(e.pointerId);
      this.drag = { pointer: e.pointerId, x: e.clientX, y: e.clientY, panX: this.pan.x, panY: this.pan.y };
      this.el.classList.add('reference-panning');
    });
    this.canvas.addEventListener('pointermove', (e) => {
      const d = this.drag;
      if (!d || d.pointer !== e.pointerId) return;
      this.pan = { x: d.panX + e.clientX - d.x, y: d.panY + e.clientY - d.y };
      this.draw();
    });
    const endDrag = (e: PointerEvent) => { if (this.drag?.pointer === e.pointerId) this.stopPan(); };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
    this.canvas.addEventListener('lostpointercapture', endDrag);
    this.bindPanelMove(title);
    new ResizeObserver(() => this.draw()).observe(this.viewport);
    this.update('Add or drop a PNG, JPG or WebP here.');
  }

  get visible(): boolean { return !this.el.hidden; }

  setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.el.hidden = !visible;
    if (visible) this.sync();
    else {
      this.setImage(undefined, null);
      this.canvas.width = this.canvas.height = 1;
    }
  }

  sync(): void {
    if (!this.visible) return;
    const ref = this.app.project?.reference;
    if (ref !== this.reference) {
      this.setImage(ref, null);
      if (ref) void this.loadImage(ref);
    } else this.draw();
  }

  private async loadImage(ref: ReferenceImage): Promise<void> {
    const id = this.loadId;
    try {
      const image = await readBitmap(ref.image);
      if (id !== this.loadId) { image.close(); return; }
      this.setImage(ref, image);
    } catch {
      if (id === this.loadId) this.update('Could not open this reference image. Try replacing it.');
    }
  }

  private async importImage(file: File): Promise<void> {
    if (!PICTURE.test(file.name) || file.size > MAX_BYTES) {
      toast('Choose a PNG, JPG or WebP under 24 MB.');
      return;
    }
    const project = this.app.project, id = ++this.importId;
    try {
      const image = await readBitmap(file);
      if (id !== this.importId || project !== this.app.project) { image.close(); return; }
      const ref = { name: file.name, image: file };
      if (this.visible) this.setImage(ref, image);
      else image.close();
      this.app.setReference(ref);
    } catch (e) {
      if (id === this.importId && project === this.app.project) {
        toast(e instanceof Error && e.message.startsWith('Use a reference') ? e.message : 'Could not open that reference image.');
      }
    }
  }

  private removeImage(): void {
    ++this.importId;
    this.app.setReference(undefined);
  }

  private setImage(ref: ReferenceImage | undefined, bitmap: ImageBitmap | null): void {
    ++this.loadId;
    this.bitmap?.close();
    this.bitmap = bitmap;
    this.reference = ref;
    this.zoomSelect.value = '1';
    this.setPicking(false);
    this.resetPan();
    this.update(bitmap ? '' : ref ? 'Opening reference…' : 'Add or drop a PNG, JPG or WebP here.');
  }

  private update(message: string): void {
    this.message.textContent = message;
    this.message.hidden = !message;
    this.imageName.textContent = this.reference?.name ?? '';
    this.imageName.title = this.imageName.textContent;
    this.add.textContent = this.reference ? 'Replace image' : 'Add Reference Image';
    this.add.setAttribute('aria-label', this.add.textContent);
    this.add.title = this.add.textContent;
    this.zoomSelect.disabled = this.pick.disabled = this.suggest.disabled = !this.bitmap;
    this.remove.disabled = !this.reference;
  }

  private setPicking(picking: boolean): void {
    this.picking = picking;
    this.pick.setAttribute('aria-pressed', String(picking));
    this.el.classList.toggle('reference-picking', picking);
  }

  private stopPan(): void {
    this.drag = null;
    this.el.classList.remove('reference-panning');
  }

  /** On narrow screens the panel can move out of the way of the drawing. */
  private bindPanelMove(title: HTMLElement): void {
    let drag: { pointer: number; x: number; y: number; right: number; top: number } | null = null;
    title.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || drag || getComputedStyle(this.el).position !== 'absolute') return;
      const pane = this.el.getBoundingClientRect(), host = this.el.parentElement!.getBoundingClientRect();
      drag = { pointer: e.pointerId, x: e.clientX, y: e.clientY, right: host.right - pane.right, top: pane.top - host.top };
      title.setPointerCapture(e.pointerId);
    });
    title.addEventListener('pointermove', (e) => {
      if (!drag || drag.pointer !== e.pointerId || !this.visible) return;
      this.el.style.setProperty('--reference-right', `${drag.right + drag.x - e.clientX}px`);
      this.el.style.setProperty('--reference-top', `${drag.top + e.clientY - drag.y}px`);
    });
    const stop = (e: PointerEvent) => { if (drag?.pointer === e.pointerId) drag = null; };
    title.addEventListener('pointerup', stop);
    title.addEventListener('pointercancel', stop);
    title.addEventListener('lostpointercapture', stop);
  }

  private resetPan(): void {
    this.stopPan();
    this.pan = { x: 0, y: 0 };
    this.el.classList.toggle('reference-zoomed', this.zoomSelect.value !== '1');
    this.draw();
  }

  private placement(width: number, height: number, image: ImageBitmap) {
    const scale = Math.min(width / image.width, height / image.height) * Number(this.zoomSelect.value);
    const w = image.width * scale, h = image.height * scale;
    const clamp = (pan: number, surplus: number) => Math.max(-surplus, Math.min(surplus, pan));
    this.pan.x = clamp(this.pan.x, Math.max(0, (w - width) / 2));
    this.pan.y = clamp(this.pan.y, Math.max(0, (h - height) / 2));
    return { x: (width - w) / 2 + this.pan.x, y: (height - h) / 2 + this.pan.y, w, h, scale };
  }

  private draw(): void {
    if (!this.visible) return;
    const { width, height } = this.canvas.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(width * dpr), h = Math.round(height * dpr);
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    const ctx = this.canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (!this.bitmap) return;
    const r = this.placement(width, height, this.bitmap);
    ctx.drawImage(this.bitmap, r.x, r.y, r.w, r.h);
  }

  private pickPixel(event: PointerEvent): void {
    const image = this.bitmap;
    if (!image) return;
    const box = this.canvas.getBoundingClientRect();
    const r = this.placement(box.width, box.height, image);
    const x = Math.floor((event.clientX - box.left - r.x) / r.scale);
    const y = Math.floor((event.clientY - box.top - r.y) / r.scale);
    if (x < 0 || y < 0 || x >= image.width || y >= image.height) return;
    const ctx = makeCanvas(1, 1).getContext('2d')!;
    ctx.drawImage(image, x, y, 1, 1, 0, 0, 1, 1);
    const [red, green, blue, alpha] = ctx.getImageData(0, 0, 1, 1).data;
    if (!alpha) { toast('Pick a pixel with colour.'); return; }
    const color = toHex([red!, green!, blue!]);
    const id = this.app.pickReferenceColor(color);
    this.setPicking(false);
    toast(id ? `Picked ${color} from the reference.` : 'The swatch palette is full.');
  }

  private suggestSwatches(): void {
    const image = this.bitmap;
    if (!image) return;
    const scale = Math.min(1, 360 / Math.max(image.width, image.height));
    const c = makeCanvas(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
    const ctx = c.getContext('2d')!;
    ctx.drawImage(image, 0, 0, c.width, c.height);
    const colors = suggestColors(ctx.getImageData(0, 0, c.width, c.height));
    const count = this.app.addReferenceSwatches(colors);
    toast(count ? `Added ${count} reference swatch${count === 1 ? '' : 'es'}.` : 'No new swatches added.');
  }
}
