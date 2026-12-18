import type { JournalEntry } from '../core/journalStore';
import type { ReleaseSpec } from '../scenes/world/releaseRitual';
import { photoFrameRect, triggerDownload, type PostcardAspect } from './postcard';
import { WORLD_TITLES } from './worldTitles';

const SERIF = '"LXGW WenKai", "Kaiti SC", "STKaiti", "KaiTi", "Songti SC", "Noto Serif SC", Georgia, serif';
const INK = '#3f3222';
const MUTED = '#74634e';
const PAPER_CARD = 'rgba(251, 246, 234, 0.96)';

export interface PhotoSettings {
  aspect: PostcardAspect;
  extraWatercolour: boolean;
  note: string;
}

/**
 * Calm paper-styled overlays for Phase 3 rituals & keepsakes:
 * - M1 Photo framing bar & crop guides
 * - M4 / E5 Watercolour postcard preview & farewell card
 * - M3 Two-page travel sketchbook journal
 * - H2 Release ritual paper note modal (text discarded immediately upon release)
 */
export class PhotoJournalUi {
  private readonly root: HTMLDivElement;
  private readonly photoBar: HTMLDivElement;
  private readonly cropBox: HTMLDivElement;
  private readonly modalBackdrop: HTMLDivElement;
  private readonly modalContent: HTMLDivElement;
  private readonly noteInput: HTMLInputElement;
  private readonly watercolourToggle: HTMLInputElement;
  private aspect: PostcardAspect = 'landscape';
  private _photoActive = false;
  private _modalOpen = false;

  onCapture?: (settings: PhotoSettings) => void;
  onExitPhoto?: () => void;
  onModalClosed?: () => void;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.dataset.hud = 'phase3-ui';
    Object.assign(this.root.style, {
      position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '620', fontFamily: SERIF,
    });

    // Subtle aspect-ratio crop frame during photo mode (M1)
    this.cropBox = document.createElement('div');
    Object.assign(this.cropBox.style, {
      position: 'fixed', left: '50%', top: '50%', transform: 'translate(-50%, -50%)',
      border: '1px solid rgba(251, 246, 234, 0.65)',
      boxShadow: '0 0 0 9999px rgba(32, 26, 20, 0.28)',
      display: 'none', pointerEvents: 'none',
    });
    const dragHint = document.createElement('div');
    dragHint.textContent = '按住画面拖动取景';
    Object.assign(dragHint.style, {
      position: 'absolute', left: '50%', top: '10px', transform: 'translateX(-50%)',
      fontSize: '13px', letterSpacing: '0.14em', color: 'rgba(251, 246, 234, 0.82)',
      textShadow: '0 1px 6px rgba(32, 26, 20, 0.5)', whiteSpace: 'nowrap',
    });
    this.cropBox.appendChild(dragHint);
    this.root.appendChild(this.cropBox);

    // Bottom photo-mode control strip (M1)
    this.photoBar = document.createElement('div');
    Object.assign(this.photoBar.style, {
      position: 'fixed', left: '50%', bottom: '24px', transform: 'translateX(-50%)',
      display: 'none', alignItems: 'center', gap: '10px', flexWrap: 'wrap', justifyContent: 'center',
      padding: '10px 18px', borderRadius: '999px',
      background: PAPER_CARD, border: '1px solid rgba(116, 99, 78, 0.28)',
      boxShadow: '0 6px 24px rgba(63, 50, 34, 0.16)', pointerEvents: 'auto', color: INK,
    });
    this.photoBar.addEventListener('click', (e) => e.stopPropagation());

    const aspectBtns: Array<{ key: PostcardAspect; label: string; btn: HTMLButtonElement }> = [];
    for (const [key, label] of [['landscape', '横幅'], ['portrait', '竖幅'], ['square', '方形']] as const) {
      const btn = this.pillButton(label, key === 'landscape', () => {
        this.aspect = key;
        aspectBtns.forEach((b) => this.styleButton(b.btn, b.key === key));
        this.updateCropGuide();
      });
      aspectBtns.push({ key, label, btn });
      this.photoBar.appendChild(btn);
    }

    const wcLabel = document.createElement('label');
    Object.assign(wcLabel.style, { display: 'flex', alignItems: 'center', gap: '5px', fontSize: '13px', color: MUTED, cursor: 'pointer' });
    this.watercolourToggle = document.createElement('input');
    this.watercolourToggle.type = 'checkbox';
    this.watercolourToggle.checked = true;
    this.watercolourToggle.style.accentColor = '#7d684d';
    wcLabel.append(this.watercolourToggle, document.createTextNode('水彩更浓'));
    this.photoBar.appendChild(wcLabel);

    this.noteInput = document.createElement('input');
    this.noteInput.type = 'text';
    this.noteInput.maxLength = 36;
    this.noteInput.placeholder = '题一句落款（可选）…';
    Object.assign(this.noteInput.style, {
      padding: '5px 10px', borderRadius: '999px', border: '1px solid rgba(116, 99, 78, 0.28)',
      background: '#fffdf7', color: INK, fontFamily: SERIF, fontSize: '13px', width: '165px', outline: 'none',
    });
    this.photoBar.appendChild(this.noteInput);

    this.photoBar.appendChild(
      this.pillButton('定格明信片', true, () => {
        this.onCapture?.({
          aspect: this.aspect,
          extraWatercolour: this.watercolourToggle.checked,
          note: this.noteInput.value,
        });
      }),
    );
    this.photoBar.appendChild(this.pillButton('返回漫步', false, () => this.onExitPhoto?.()));
    this.root.appendChild(this.photoBar);

    // Paper modal container for Postcard Preview, Farewell (E5), Travel Journal (M3), and Release Note (H2)
    this.modalBackdrop = document.createElement('div');
    Object.assign(this.modalBackdrop.style, {
      position: 'fixed', inset: '0', display: 'none', alignItems: 'center', justifyContent: 'center',
      background: 'rgba(244, 236, 216, 0.86)', backdropFilter: 'blur(5px)',
      pointerEvents: 'auto', padding: '24px',
    });
    this.modalBackdrop.addEventListener('click', (e) => e.stopPropagation());

    this.modalContent = document.createElement('div');
    Object.assign(this.modalContent.style, {
      maxWidth: '780px', maxHeight: '88vh', overflowY: 'auto',
      padding: '24px 28px', borderRadius: '16px', background: PAPER_CARD,
      border: '1px solid rgba(116, 99, 78, 0.25)',
      boxShadow: '0 12px 40px rgba(63, 50, 34, 0.16)', color: INK, textAlign: 'center',
    });
    this.modalBackdrop.appendChild(this.modalContent);
    this.root.appendChild(this.modalBackdrop);
    parent.appendChild(this.root);

    window.addEventListener('resize', () => { if (this._photoActive) this.updateCropGuide(); });
  }

  get photoActive(): boolean { return this._photoActive; }
  get modalOpen(): boolean { return this._modalOpen; }

  setPhotoMode(active: boolean): void {
    this._photoActive = active;
    this.photoBar.style.display = active ? 'flex' : 'none';
    this.cropBox.style.display = active ? 'block' : 'none';
    if (active) this.updateCropGuide();
  }

  /** Shows the composed postcard (M4) or farewell card (E5). */
  showPostcard(dataUrl: string, opts: { worldName: string; dateText: string; farewell?: boolean }): void {
    this.modalContent.innerHTML = '';
    const title = document.createElement('div');
    title.textContent = opts.farewell ? '今天就到这里' : `${opts.worldName} · 明信片`;
    Object.assign(title.style, { fontSize: '22px', letterSpacing: '0.18em', marginBottom: '6px' });

    const sub = document.createElement('div');
    sub.textContent = opts.farewell
      ? '今日旅途已收进画册 · 愿归去时，心比来时轻'
      : '已悄悄贴进你的旅行手账';
    Object.assign(sub.style, { fontSize: '13px', letterSpacing: '0.12em', color: MUTED, marginBottom: '14px' });

    const img = document.createElement('img');
    img.src = dataUrl;
    Object.assign(img.style, {
      maxWidth: '100%', maxHeight: '58vh', borderRadius: '6px',
      boxShadow: '0 6px 20px rgba(63, 50, 34, 0.18)', display: 'block', margin: '0 auto 16px',
    });

    const row = document.createElement('div');
    Object.assign(row.style, { display: 'flex', gap: '12px', justifyContent: 'center' });
    row.append(
      this.pillButton('保存明信片', true, () => triggerDownload(dataUrl, `haer-${opts.dateText}.png`)),
      this.pillButton(opts.farewell ? '回到画里' : '继续漫步', false, () => this.closeModal()),
    );

    this.modalContent.append(title, sub, img, row);
    this.openModal();
  }

  /** Shows the two-page travel sketchbook (M3). */
  showJournal(visitedWorlds: readonly string[], entries: readonly JournalEntry[]): void {
    this.modalContent.innerHTML = '';
    const heading = document.createElement('div');
    heading.textContent = '旅行手账';
    Object.assign(heading.style, { fontSize: '24px', letterSpacing: '0.22em', marginBottom: '6px' });

    const stampRow = document.createElement('div');
    Object.assign(stampRow.style, {
      display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center', margin: '12px 0 18px',
    });
    const seen = new Set(visitedWorlds);
    for (const [id, meta] of Object.entries(WORLD_TITLES)) {
      if (!seen.has(id)) continue;
      const chip = document.createElement('span');
      chip.textContent = meta.name;
      Object.assign(chip.style, {
        padding: '4px 12px', borderRadius: '999px', fontSize: '13px', letterSpacing: '0.1em',
        background: 'rgba(125, 104, 77, 0.12)', border: '1px solid rgba(116, 99, 78, 0.25)', color: INK,
      });
      stampRow.appendChild(chip);
    }

    this.modalContent.append(heading, stampRow);

    if (entries.length === 0) {
      const empty = document.createElement('div');
      empty.textContent = '画页还空着。漫步时按 P 可以停下来拍一张水彩明信片。';
      Object.assign(empty.style, { fontSize: '14px', color: MUTED, padding: '26px 12px' });
      this.modalContent.appendChild(empty);
    } else {
      const grid = document.createElement('div');
      Object.assign(grid.style, {
        display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
        gap: '14px', marginBottom: '18px', textAlign: 'left',
      });
      for (const e of entries) {
        const card = document.createElement('div');
        Object.assign(card.style, {
          background: '#fffdf7', borderRadius: '8px', padding: '8px',
          border: '1px solid rgba(116, 99, 78, 0.2)', cursor: 'pointer',
        });
        card.title = '点击保存';
        card.addEventListener('click', () => triggerDownload(e.thumbUrl, `haer-${e.dateText}.jpg`));
        const img = document.createElement('img');
        img.src = e.thumbUrl;
        Object.assign(img.style, { width: '100%', borderRadius: '4px', display: 'block', marginBottom: '6px' });
        const cap = document.createElement('div');
        cap.textContent = e.note ? `${e.note}` : e.worldName;
        Object.assign(cap.style, { fontSize: '13px', color: INK });
        const meta = document.createElement('div');
        meta.textContent = `${e.seasonText ? `${e.seasonText} · ` : ''}${e.worldName} · ${e.dateText}`;
        Object.assign(meta.style, { fontSize: '11px', color: MUTED });
        card.append(img, cap, meta);
        grid.appendChild(card);
      }
      this.modalContent.appendChild(grid);
    }

    this.modalContent.appendChild(this.pillButton('合上手账', true, () => this.closeModal()));
    this.openModal();
  }

  /** Shows the quiet "letting go" note card (H2). Note text is discarded immediately upon release. */
  showReleasePrompt(spec: ReleaseSpec, onRelease: () => void): void {
    this.modalContent.innerHTML = '';
    const title = document.createElement('div');
    title.textContent = spec.title;
    Object.assign(title.style, { fontSize: '22px', letterSpacing: '0.2em', marginBottom: '8px' });

    const desc = document.createElement('div');
    desc.textContent = '写下的字不会被保存或上传，漂远后就会彻底散去。';
    Object.assign(desc.style, { fontSize: '13px', color: MUTED, marginBottom: '14px' });

    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 60;
    input.placeholder = spec.placeholder;
    Object.assign(input.style, {
      width: 'min(420px, 76vw)', padding: '10px 16px', borderRadius: '10px',
      border: '1px solid rgba(116, 99, 78, 0.3)', background: '#fffdf7',
      color: INK, fontFamily: SERIF, fontSize: '15px', outline: 'none', marginBottom: '16px',
    });

    const row = document.createElement('div');
    Object.assign(row.style, { display: 'flex', gap: '12px', justifyContent: 'center' });
    row.append(
      this.pillButton(spec.button, true, () => {
        input.value = ''; // Explicitly discard note from memory.
        this.closeModal();
        onRelease();
      }),
      this.pillButton('先留着', false, () => {
        input.value = '';
        this.closeModal();
      }),
    );

    this.modalContent.append(title, desc, input, row);
    this.openModal();
    setTimeout(() => input.focus(), 30);
  }

  closeModal(): void {
    if (!this._modalOpen) return;
    this._modalOpen = false;
    this.modalBackdrop.style.display = 'none';
    this.modalContent.innerHTML = '';
    this.onModalClosed?.();
  }

  private openModal(): void {
    this._modalOpen = true;
    this.modalBackdrop.style.display = 'flex';
  }

  private updateCropGuide(): void {
    const r = photoFrameRect(window.innerWidth, window.innerHeight, this.aspect);
    this.cropBox.style.width = `${Math.round(r.w)}px`;
    this.cropBox.style.height = `${Math.round(r.h)}px`;
  }

  private pillButton(label: string, primary: boolean, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    this.styleButton(btn, primary);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    return btn;
  }

  private styleButton(btn: HTMLButtonElement, primary: boolean): void {
    Object.assign(btn.style, {
      padding: '6px 14px', borderRadius: '999px', cursor: 'pointer',
      fontFamily: SERIF, fontSize: '13px', letterSpacing: '0.08em',
      border: primary ? '1px solid #6b573f' : '1px solid rgba(116, 99, 78, 0.34)',
      background: primary ? '#5c4b37' : 'rgba(244, 236, 216, 0.75)',
      color: primary ? '#fbf6ea' : INK,
    });
  }
}
