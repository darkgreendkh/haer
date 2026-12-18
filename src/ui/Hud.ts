import { LOAD_FAILED_TEXT } from '../core/SceneManager';
import type { SeasonPlace, SeasonPreference } from '../core/season';
import { activeComfort, type ComfortSettings } from '../core/settings';
import type { WorldTitle } from './worldTitles';

export const LOADING_TEXT = '正在展开草原…';
export const LOADING_Z = '1500';
export const ENTRY_TITLE = '会走路的魔法城堡';
export const ENTRY_CTA = '点一下，走进去';
export const WELCOME_BACK_TEXT = '欢迎回来';
const PAUSE_TITLE = '暂歇片刻';
const PAUSE_SUB = '点击空白处继续漫步';
const PAUSE_KEYS = 'WASD 漫步 · 鼠标 环视 · E 互动 · P 拍照 · Esc 暂停';

const SERIF_FONT = '"LXGW WenKai", "Kaiti SC", "STKaiti", "KaiTi", "Songti SC", "Noto Serif SC", Georgia, serif';
const PAPER_BG = 'radial-gradient(ellipse at 50% 48%, #f8f1e0 0%, #f4ecd8 62%, #e6d8be 100%)';
const PAPER_VEIL = 'radial-gradient(ellipse at 50% 48%, rgba(248, 241, 224, 0.72) 0%, rgba(244, 236, 216, 0.86) 100%)';
const INK_PRIMARY = '#3f3222';
const INK_MUTED = '#74634e';

/**
 * Soft show/hide by opacity (C5, E3). The element stays laid out so the opacity transition actually runs both
 * ways; visibility flips to hidden only after the fade-out has finished, so hidden text never catches clicks
 * or screen readers. Text is kept while fading out so the words dissolve instead of vanishing first.
 */
export function setSoftVisible(el: HTMLElement, visible: boolean, fadeMs: number): void {
  if ((el.dataset.visible === '1') === visible && el.style.visibility !== '') return;
  el.dataset.visible = visible ? '1' : '0';
  el.style.transition = visible
    ? `opacity ${fadeMs}ms ease, visibility 0s linear 0s`
    : `opacity ${fadeMs}ms ease, visibility 0s linear ${fadeMs}ms`;
  el.style.visibility = visible ? 'visible' : 'hidden';
  el.style.opacity = visible ? '1' : '0';
}

function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

const PROMPT_FADE_MS = 260;
const HINT_FADE_MS = 900;
const TITLE_FADE_MS = 1200;
const INSCRIPTION_FADE_MS = 1400;

export interface HudCallbacks {
  onResume?: () => void;
  onReturnToDoor?: () => void;
  onPhotoMode?: () => void;
  onOpenJournal?: () => void;
  onFarewell?: () => void;
  onComfortChange?: (patch: Partial<ComfortSettings>) => void;
}

export class Hud {
  private readonly pause: HTMLDivElement;
  private readonly pauseTitle: HTMLDivElement;
  private readonly pauseWelcome: HTMLDivElement;
  private readonly pauseSeason: HTMLDivElement;
  private readonly seasonButtons: Array<{ pref: SeasonPreference; btn: HTMLButtonElement }> = [];
  private readonly seasonRow: HTMLDivElement;
  private readonly seasonText: HTMLSpanElement;
  /** L6: whose season the settings row turns (the scene the walker is in); null hides the row. */
  private seasonPlace: SeasonPlace | null = 'grassland';
  private readonly pauseSub: HTMLDivElement;
  private readonly pauseCard: HTMLDivElement;
  private readonly pauseKeys: HTMLDivElement;
  private readonly loading: HTMLDivElement;
  private readonly loadingLabel: HTMLSpanElement;
  private readonly prompt: HTMLDivElement;
  private readonly hint: HTMLDivElement;
  private readonly worldTitle: HTMLDivElement;
  private readonly worldTitleName: HTMLDivElement;
  private readonly worldTitleSub: HTMLDivElement;
  private readonly inscription: HTMLDivElement;
  private readonly crosshair: HTMLDivElement;
  private readonly fovInput: HTMLInputElement;
  private readonly fovValue: HTMLSpanElement;
  private readonly sensInput: HTMLInputElement;
  private readonly sensValue: HTMLSpanElement;
  private readonly speedInput: HTMLInputElement;
  private readonly speedValue: HTMLSpanElement;
  private readonly reducedInput: HTMLInputElement;
  private readonly inscriptionInput: HTMLInputElement;

  private callbacks: HudCallbacks = {};
  private paused = false;
  private hasEntered = false;
  private returningVisitor = false;
  private seasonLineSet = false;
  private crosshairEnabled = true;
  private uiQuiet = false;
  private promptActive = false;

  constructor(root: HTMLElement) {
    // Child 0: Entry / pause paper veil (E1, E3, C1, W5)
    this.pause = document.createElement('div');
    this.pause.dataset.hud = 'pause';
    Object.assign(this.pause.style, {
      position: 'fixed', inset: '0', display: 'none', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center', gap: '12px',
      pointerEvents: 'none', zIndex: '500', background: PAPER_VEIL,
      backdropFilter: 'blur(3px)', color: INK_PRIMARY, fontFamily: SERIF_FONT,
      textAlign: 'center', transition: 'opacity 500ms ease',
    });

    this.pauseWelcome = document.createElement('div');
    Object.assign(this.pauseWelcome.style, {
      fontSize: '14px', letterSpacing: '0.24em', color: INK_MUTED, display: 'none',
    });
    this.pauseWelcome.textContent = WELCOME_BACK_TEXT;

    // L6: one quiet line on the entry page saying what time of year the meadow is in.
    this.pauseSeason = document.createElement('div');
    Object.assign(this.pauseSeason.style, {
      fontSize: '14px', letterSpacing: '0.24em', color: INK_MUTED, display: 'none',
    });

    this.pauseTitle = document.createElement('div');
    Object.assign(this.pauseTitle.style, {
      fontSize: '30px', letterSpacing: '0.22em', fontWeight: '400', color: INK_PRIMARY,
      textShadow: '0 1px 12px rgba(255, 250, 240, 0.9)',
    });
    this.pauseSub = document.createElement('div');
    Object.assign(this.pauseSub.style, {
      fontSize: '16px', letterSpacing: '0.16em', color: INK_MUTED,
      animation: 'haer-breathe 4.2s ease-in-out infinite',
    });

    // Paper comfort-settings card shown only when pausing after entering (C1 + W5)
    this.pauseCard = document.createElement('div');
    this.pauseCard.dataset.hud = 'comfort-card';
    Object.assign(this.pauseCard.style, {
      display: 'none', flexDirection: 'column', gap: '12px',
      marginTop: '10px', padding: '18px 24px', minWidth: '290px',
      borderRadius: '14px', background: 'rgba(251, 246, 234, 0.92)',
      border: '1px solid rgba(116, 99, 78, 0.24)',
      boxShadow: '0 8px 28px rgba(63, 50, 34, 0.12)',
      pointerEvents: 'auto', textAlign: 'left',
    });
    // Prevent clicks inside the settings card from immediately locking pointer lock.
    this.pauseCard.addEventListener('click', (e) => e.stopPropagation());

    const actionsRow = document.createElement('div');
    Object.assign(actionsRow.style, { display: 'flex', gap: '10px', justifyContent: 'center', marginBottom: '4px' });
    const makeBtn = (label: string, primary: boolean, onClick: () => void) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      Object.assign(btn.style, {
        flex: '1', padding: '7px 14px', borderRadius: '999px', cursor: 'pointer',
        fontFamily: SERIF_FONT, fontSize: '14px', letterSpacing: '0.1em',
        border: primary ? '1px solid #6b573f' : '1px solid rgba(116, 99, 78, 0.35)',
        background: primary ? '#5c4b37' : 'rgba(244, 236, 216, 0.7)',
        color: primary ? '#fbf6ea' : INK_PRIMARY,
      });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick();
      });
      return btn;
    };
    actionsRow.append(
      makeBtn('继续漫步', true, () => this.callbacks.onResume?.()),
      makeBtn('回到门口', false, () => this.callbacks.onReturnToDoor?.()),
    );
    this.pauseCard.appendChild(actionsRow);

    const keepsakeRow = document.createElement('div');
    Object.assign(keepsakeRow.style, { display: 'flex', gap: '8px', justifyContent: 'center', marginBottom: '4px' });
    keepsakeRow.append(
      makeBtn('拍照留念', false, () => this.callbacks.onPhotoMode?.()),
      makeBtn('旅行手账', false, () => this.callbacks.onOpenJournal?.()),
      makeBtn('今天就到这里', false, () => this.callbacks.onFarewell?.()),
    );
    this.pauseCard.appendChild(keepsakeRow);

    const makeSlider = (label: string, min: number, max: number, step: number, value: number, fmt: (v: number) => string, onChange: (v: number) => void) => {
      const row = document.createElement('label');
      Object.assign(row.style, { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13px', color: INK_MUTED });
      const top = document.createElement('div');
      Object.assign(top.style, { display: 'flex', justifyContent: 'space-between' });
      const title = document.createElement('span');
      title.textContent = label;
      const val = document.createElement('span');
      val.textContent = fmt(value);
      val.style.color = INK_PRIMARY;
      top.append(title, val);
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(value);
      input.style.accentColor = '#7d684d';
      input.addEventListener('input', () => {
        const num = Number(input.value);
        val.textContent = fmt(num);
        onChange(num);
      });
      row.append(top, input);
      this.pauseCard.appendChild(row);
      return { input, val };
    };

    const fov = makeSlider('视野角度', 60, 90, 1, activeComfort.fovDeg, (v) => `${Math.round(v)}°`, (v) =>
      this.callbacks.onComfortChange?.({ fovDeg: v }),
    );
    this.fovInput = fov.input;
    this.fovValue = fov.val;

    const sens = makeSlider('鼠标灵敏度', 0.5, 1.8, 0.05, activeComfort.mouseSensitivityScale, (v) => `${v.toFixed(2)}×`, (v) =>
      this.callbacks.onComfortChange?.({ mouseSensitivityScale: v }),
    );
    this.sensInput = sens.input;
    this.sensValue = sens.val;

    const speed = makeSlider('漫步步速', 2.0, 4.0, 0.1, activeComfort.walkSpeed, (v) => `${v.toFixed(1)} m/s`, (v) =>
      this.callbacks.onComfortChange?.({ walkSpeed: v }),
    );
    this.speedInput = speed.input;
    this.speedValue = speed.val;

    // L6: each place's season follows the calendar unless one is pinned here (the row turns the place you are in).
    const seasonRow = document.createElement('div');
    this.seasonRow = seasonRow;
    Object.assign(seasonRow.style, {
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px',
      fontSize: '13px', color: INK_MUTED,
    });
    const seasonText = document.createElement('span');
    seasonText.textContent = '草原的季节';
    this.seasonText = seasonText;
    const seasonPills = document.createElement('div');
    Object.assign(seasonPills.style, { display: 'flex', gap: '4px' });
    const seasonChoices: Array<[SeasonPreference, string]> = [
      ['auto', '随日历'], ['spring', '春'], ['summer', '夏'], ['autumn', '秋'], ['winter', '冬'],
    ];
    for (const [pref, label] of seasonChoices) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = label;
      btn.dataset.season = pref;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const place = this.seasonPlace;
        if (!place) return;
        this.markSeason(pref);
        this.callbacks.onComfortChange?.({ seasons: { ...activeComfort.seasons, [place]: pref } });
      });
      this.seasonButtons.push({ pref, btn });
      seasonPills.appendChild(btn);
    }
    seasonRow.append(seasonText, seasonPills);
    this.pauseCard.appendChild(seasonRow);
    this.markSeason(activeComfort.seasons.grassland);

    const reducedRow = document.createElement('label');
    Object.assign(reducedRow.style, {
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      fontSize: '13px', color: INK_MUTED, marginTop: '2px', cursor: 'pointer',
    });
    const reducedText = document.createElement('span');
    reducedText.textContent = '减少动态（关闭光束与缓推镜头）';
    this.reducedInput = document.createElement('input');
    this.reducedInput.type = 'checkbox';
    this.reducedInput.checked = activeComfort.reducedMotion;
    this.reducedInput.style.accentColor = '#7d684d';
    this.reducedInput.addEventListener('change', () => {
      this.callbacks.onComfortChange?.({ reducedMotion: this.reducedInput.checked });
    });
    reducedRow.append(reducedText, this.reducedInput);
    this.pauseCard.appendChild(reducedRow);

    const inscrRow = document.createElement('label');
    Object.assign(inscrRow.style, {
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      fontSize: '13px', color: INK_MUTED, cursor: 'pointer',
    });
    const inscrText = document.createElement('span');
    inscrText.textContent = '显示观景题字';
    this.inscriptionInput = document.createElement('input');
    this.inscriptionInput.type = 'checkbox';
    this.inscriptionInput.checked = activeComfort.showInscriptions;
    this.inscriptionInput.style.accentColor = '#7d684d';
    this.inscriptionInput.addEventListener('change', () => {
      this.callbacks.onComfortChange?.({ showInscriptions: this.inscriptionInput.checked });
    });
    inscrRow.append(inscrText, this.inscriptionInput);
    this.pauseCard.appendChild(inscrRow);

    this.pauseKeys = document.createElement('div');
    Object.assign(this.pauseKeys.style, {
      marginTop: '14px', fontSize: '13px', letterSpacing: '0.08em',
      color: 'rgba(116, 99, 78, 0.78)', display: 'none',
    });
    this.pauseKeys.textContent = PAUSE_KEYS;
    this.pause.append(this.pauseWelcome, this.pauseSeason, this.pauseTitle, this.pauseSub, this.pauseCard, this.pauseKeys);
    this.renderPauseCopy();
    root.appendChild(this.pause);

    // Child 1: Paper-and-pigment loading overlay (E1)
    // Above the fader (z 1000) so it stays readable while the fader is opaque during the boot load.
    this.loading = document.createElement('div');
    this.loading.dataset.hud = 'loading';
    Object.assign(this.loading.style, {
      position: 'fixed', inset: '0', display: 'none', alignItems: 'center', justifyContent: 'center',
      pointerEvents: 'none', zIndex: LOADING_Z, background: PAPER_BG,
      color: INK_PRIMARY, fontFamily: SERIF_FONT, fontSize: '18px', letterSpacing: '0.14em',
    });
    const wash = document.createElement('div');
    Object.assign(wash.style, {
      position: 'absolute', width: '320px', height: '320px', borderRadius: '50%',
      background: 'radial-gradient(circle, rgba(162, 196, 134, 0.32) 0%, rgba(154, 188, 212, 0.22) 48%, rgba(244, 236, 216, 0) 72%)',
      animation: 'haer-bloom 3.6s ease-in-out infinite alternate',
      pointerEvents: 'none',
    });
    this.loadingLabel = document.createElement('span');
    Object.assign(this.loadingLabel.style, { position: 'relative', zIndex: '1' });
    this.loading.append(wash, this.loadingLabel);
    root.appendChild(this.loading);

    // Child 2: Quiet watercolour-paper interact prompt (E3, C5)
    this.prompt = document.createElement('div');
    this.prompt.dataset.hud = 'prompt';
    Object.assign(this.prompt.style, {
      position: 'fixed', left: '50%', top: 'calc(50% + 24px)', transform: 'translateX(-50%)',
      display: 'block', pointerEvents: 'none', zIndex: '400',
      color: INK_PRIMARY, fontFamily: SERIF_FONT, fontSize: '15px', letterSpacing: '0.08em',
      padding: '5px 14px', borderRadius: '999px',
      background: 'rgba(248, 241, 224, 0.82)',
      border: '1px solid rgba(116, 99, 78, 0.24)',
      boxShadow: '0 2px 10px rgba(63, 50, 34, 0.12)',
      whiteSpace: 'nowrap',
    });
    setSoftVisible(this.prompt, false, 0);
    root.appendChild(this.prompt);

    // Child 3: Progressive bottom hint (E3)
    this.hint = document.createElement('div');
    this.hint.dataset.hud = 'hint';
    Object.assign(this.hint.style, {
      position: 'fixed', left: '50%', bottom: '42px', transform: 'translateX(-50%)',
      display: 'block', pointerEvents: 'none', zIndex: '400',
      color: INK_PRIMARY, fontFamily: SERIF_FONT, fontSize: '15px', letterSpacing: '0.14em',
      padding: '6px 16px', borderRadius: '999px',
      background: 'rgba(248, 241, 224, 0.72)',
      border: '1px solid rgba(116, 99, 78, 0.18)',
      whiteSpace: 'nowrap',
    });
    setSoftVisible(this.hint, false, 0);
    root.appendChild(this.hint);

    // Child 4: First-arrival world name reveal (E4)
    this.worldTitle = document.createElement('div');
    this.worldTitle.dataset.hud = 'world-title';
    Object.assign(this.worldTitle.style, {
      position: 'fixed', left: '50%', bottom: '82px', transform: 'translateX(-50%)',
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px',
      pointerEvents: 'none', zIndex: '390',
      padding: '10px 26px', borderRadius: '14px',
      background: 'rgba(248, 241, 224, 0.74)',
      border: '1px solid rgba(116, 99, 78, 0.18)',
      color: INK_PRIMARY, fontFamily: SERIF_FONT,
    });
    setSoftVisible(this.worldTitle, false, 0);
    this.worldTitleName = document.createElement('div');
    Object.assign(this.worldTitleName.style, { fontSize: '20px', letterSpacing: '0.22em' });
    this.worldTitleSub = document.createElement('div');
    Object.assign(this.worldTitleSub.style, { fontSize: '13px', letterSpacing: '0.14em', color: INK_MUTED });
    this.worldTitle.append(this.worldTitleName, this.worldTitleSub);
    root.appendChild(this.worldTitle);

    // Child 5: Quiet seated viewpoint inscription (H5) — always placed before crosshair!
    this.inscription = document.createElement('div');
    this.inscription.dataset.hud = 'inscription';
    Object.assign(this.inscription.style, {
      position: 'fixed', left: '50%', bottom: '92px', transform: 'translateX(-50%)',
      display: 'block', pointerEvents: 'none', zIndex: '385',
      maxWidth: 'min(520px, 84vw)', textAlign: 'center',
      padding: '8px 22px', borderRadius: '999px',
      background: 'rgba(248, 241, 224, 0.68)',
      border: '1px solid rgba(116, 99, 78, 0.16)',
      color: INK_PRIMARY, fontFamily: SERIF_FONT, fontSize: '15px', letterSpacing: '0.14em',
    });
    setSoftVisible(this.inscription, false, 0);
    root.appendChild(this.inscription);

    // Last child: Near-transparent resting crosshair that gently wakes up on targets (C5)
    this.crosshair = document.createElement('div');
    this.crosshair.dataset.hud = 'crosshair';
    Object.assign(this.crosshair.style, {
      position: 'fixed', left: '50%', top: '50%', width: '5px', height: '5px',
      marginLeft: '-2.5px', marginTop: '-2.5px', borderRadius: '50%',
      background: 'rgba(255, 251, 242, 0.92)',
      boxShadow: '0 0 0 1px rgba(63, 50, 34, 0.38)',
      opacity: '0.22', transition: 'opacity 260ms ease, transform 260ms ease',
      pointerEvents: 'none', zIndex: '400',
    });
    root.appendChild(this.crosshair);
    this.updateCrosshair();
  }

  setCallbacks(callbacks: HudCallbacks): void {
    this.callbacks = callbacks;
  }

  syncComfort(c: ComfortSettings): void {
    this.fovInput.value = String(c.fovDeg);
    this.fovValue.textContent = `${Math.round(c.fovDeg)}°`;
    this.sensInput.value = String(c.mouseSensitivityScale);
    this.sensValue.textContent = `${c.mouseSensitivityScale.toFixed(2)}×`;
    this.speedInput.value = String(c.walkSpeed);
    this.speedValue.textContent = `${c.walkSpeed.toFixed(1)} m/s`;
    this.reducedInput.checked = c.reducedMotion;
    this.inscriptionInput.checked = c.showInscriptions;
    if (this.seasonPlace) this.markSeason(c.seasons[this.seasonPlace]);
  }

  /** L6: point the season row at a place ("星空下的湖的季节"); null hides it (a place with no season of its own). */
  setSeasonPlace(place: SeasonPlace | null, name: string): void {
    this.seasonPlace = place;
    this.seasonRow.style.display = place ? 'flex' : 'none';
    if (!place) return;
    this.seasonText.textContent = `${name}的季节`;
    this.markSeason(activeComfort.seasons[place]);
  }

  /** L6: the entry page's season line ("此刻草原正值初冬"); null hides it. */
  setSeasonLine(text: string | null): void {
    this.pauseSeason.textContent = text ?? '';
    this.seasonLineSet = text !== null;
    this.renderPauseCopy();
  }

  private markSeason(pref: SeasonPreference): void {
    for (const { pref: p, btn } of this.seasonButtons) {
      const on = p === pref;
      Object.assign(btn.style, {
        padding: '2px 9px', borderRadius: '999px', cursor: 'pointer',
        fontFamily: SERIF_FONT, fontSize: '12px', letterSpacing: '0.06em',
        border: on ? '1px solid #6b573f' : '1px solid rgba(116, 99, 78, 0.3)',
        background: on ? '#5c4b37' : 'rgba(244, 236, 216, 0.7)',
        color: on ? '#fbf6ea' : INK_PRIMARY,
      });
    }
  }

  /** M2: a quiet "欢迎回来" on the entry page, optionally naming where the last walk ended. */
  setReturningVisitor(returning: boolean, lastWorldName?: string | null): void {
    this.returningVisitor = returning;
    this.pauseWelcome.textContent = returning && lastWorldName
      ? `${WELCOME_BACK_TEXT} · 上次走到了${lastWorldName}`
      : WELCOME_BACK_TEXT;
    this.renderPauseCopy();
  }

  /** Marks that the player has stepped into the painting at least once; later pauses show the comfort card. */
  markEntered(): void {
    if (this.hasEntered) return;
    this.hasEntered = true;
    this.renderPauseCopy();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.pause.style.display = paused ? 'flex' : 'none';
    if (paused) {
      this.setHint(null);
      this.setInscription(null);
    }
    this.updateCrosshair();
  }

  /** Shows 'E ' + text just below the crosshair; null fades it away. */
  setPrompt(text: string | null): void {
    const active = text !== null;
    if (active) setText(this.prompt, `E ${text}`);
    setSoftVisible(this.prompt, active, PROMPT_FADE_MS);
    if (active !== this.promptActive) {
      this.promptActive = active;
      this.updateCrosshair();
    }
  }

  /** Progressive quiet hint near the bottom of the screen; null fades it away. */
  setHint(text: string | null): void {
    const show = text !== null && !this.uiQuiet && !this.paused;
    if (show) setText(this.hint, text);
    setSoftVisible(this.hint, show, HINT_FADE_MS);
  }

  /** Soft first-arrival world name reveal (E4). */
  setWorldTitle(title: WorldTitle | null): void {
    const show = title !== null && !this.uiQuiet;
    if (show) {
      setText(this.worldTitleName, title.name);
      setText(this.worldTitleSub, title.subtitle);
    }
    setSoftVisible(this.worldTitle, show, TITLE_FADE_MS);
  }

  /** Soft seated viewpoint inscription (H5). */
  setInscription(text: string | null): void {
    const show = text !== null && !this.paused;
    if (show) setText(this.inscription, text);
    setSoftVisible(this.inscription, show, INSCRIPTION_FADE_MS);
  }

  /** Hides even the resting crosshair & hints when sitting quietly for a full minute (W4, C5). */
  setUiQuiet(quiet: boolean): void {
    if (this.uiQuiet === quiet) return;
    this.uiQuiet = quiet;
    if (quiet) {
      this.setHint(null);
      this.setWorldTitle(null);
    }
    this.updateCrosshair();
  }

  /** The crosshair is shown only while playing; still mode (no player) turns it off for good. */
  setCrosshairEnabled(enabled: boolean): void {
    this.crosshairEnabled = enabled;
    this.updateCrosshair();
  }

  private renderPauseCopy(): void {
    if (this.hasEntered) {
      this.pauseWelcome.style.display = 'none';
      this.pauseSeason.style.display = 'none';
      this.pauseTitle.textContent = PAUSE_TITLE;
      this.pauseSub.textContent = PAUSE_SUB;
      this.pauseCard.style.display = 'flex';
      this.pauseKeys.style.display = 'block';
    } else {
      this.pauseWelcome.style.display = this.returningVisitor ? 'block' : 'none';
      this.pauseSeason.style.display = this.seasonLineSet ? 'block' : 'none';
      this.pauseTitle.textContent = ENTRY_TITLE;
      this.pauseSub.textContent = ENTRY_CTA;
      this.pauseCard.style.display = 'none';
      this.pauseKeys.style.display = 'none';
    }
  }

  private updateCrosshair(): void {
    const visible = this.crosshairEnabled && !this.paused && !this.uiQuiet;
    this.crosshair.style.display = visible ? 'block' : 'none';
    this.crosshair.style.opacity = this.promptActive ? '0.88' : '0.22';
    this.crosshair.style.transform = this.promptActive ? 'scale(1.25)' : 'scale(1)';
  }

  setLoading(text: string | null): void {
    this.loadingLabel.textContent = text ?? '';
    this.loading.style.display = text === null ? 'none' : 'flex';
  }
}

/**
 * Runs the whole boot behind the loading overlay. On success the overlay hides; on failure it
 * stays visible with the failure text and the cause is logged (never rethrown).
 */
export async function bootWithOverlay(hud: Hud, boot: () => Promise<void>, text: string = LOADING_TEXT): Promise<void> {
  hud.setLoading(text);
  try {
    await boot();
    hud.setLoading(null);
  } catch (err) {
    console.error(err);
    hud.setLoading(LOAD_FAILED_TEXT);
  }
}
