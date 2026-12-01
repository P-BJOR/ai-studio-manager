import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from '../data/store.ts';
import { CARD_WIDTH, placeCard, TUTORIAL_STEPS, type Rect } from './tutorial.ts';

/** The visible part of the element, or null when it is missing or entirely off screen. */
function measure(selector: string | undefined): Rect | null {
  if (!selector) return null;
  const el = document.querySelector(selector);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const left = Math.max(0, r.left);
  const top = Math.max(0, r.top);
  const right = Math.min(window.innerWidth, r.right);
  const bottom = Math.min(window.innerHeight, r.bottom);
  return right - left > 4 && bottom - top > 4 ? { left, top, width: right - left, height: bottom - top } : null;
}

const sameRect = (a: Rect | null, b: Rect | null) =>
  a === b || (a !== null && b !== null && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height);

/**
 * Guided tour (V1.0). Opens by itself the first time the app is used on this computer and again from
 * the Tutorial button in the top bar. Each step highlights one part of the screen.
 */
export function Tutorial() {
  const open = useStore((s) => s.tutorialOpen);
  const loaded = useStore((s) => s.loaded);
  const seen = useStore((s) => s.tutorialSeen);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [cardHeight, setCardHeight] = useState(240);
  const [viewport, setViewport] = useState({ w: window.innerWidth, h: window.innerHeight });
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  // First run on this computer.
  useEffect(() => {
    if (loaded && !seen) useStore.getState().openTutorial(true);
  }, [loaded, seen]);

  useEffect(() => {
    if (open) setIndex(0);
  }, [open]);

  const step = TUTORIAL_STEPS[Math.min(index, TUTORIAL_STEPS.length - 1)]!;
  const last = index >= TUTORIAL_STEPS.length - 1;

  // Follow the highlighted element while the layout settles (lazy 3D view, panels, window resizes).
  useEffect(() => {
    if (!open) return;
    // Small windows: bring the element into view first (the side columns scroll).
    const el = step.target ? document.querySelector(step.target) : null;
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView({ block: r.height > window.innerHeight ? 'start' : 'center' });
    }
    const update = () => {
      setRect((prev) => {
        const next = measure(step.target);
        return sameRect(prev, next) ? prev : next;
      });
      setViewport((v) => (v.w === window.innerWidth && v.h === window.innerHeight ? v : { w: window.innerWidth, h: window.innerHeight }));
    };
    update();
    const timer = window.setInterval(update, 250);
    window.addEventListener('resize', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', update);
    };
  }, [open, step.target]);

  useLayoutEffect(() => {
    if (open && cardRef.current) setCardHeight(cardRef.current.offsetHeight);
  }, [open, index, viewport.w]);

  useEffect(() => {
    if (open) nextRef.current?.focus();
  }, [open, index]);

  if (!open) return null;
  const close = () => {
    useStore.getState().openTutorial(false);
    window.scrollTo({ top: 0 });
  };
  const next = () => (last ? close() : setIndex(index + 1));
  const back = () => setIndex(Math.max(0, index - 1));
  const pos = placeCard(rect, cardHeight, viewport.w, viewport.h);
  const pad = 6;

  return (
    <div
      className="tutorial-layer"
      onKeyDown={(e) => {
        if (e.key === 'Escape') close();
        else if (e.key === 'ArrowRight') next();
        else if (e.key === 'ArrowLeft') back();
      }}
    >
      {rect ? (
        <div
          className="tutorial-spotlight"
          style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }}
          aria-hidden="true"
        />
      ) : (
        <div className="tutorial-dim" aria-hidden="true" />
      )}
      <div
        ref={cardRef}
        className="tutorial-card"
        role="dialog"
        aria-modal="true"
        aria-label="Tutorial"
        style={{ left: pos.left, top: pos.top, width: CARD_WIDTH }}
      >
        <p className="tutorial-count">
          {index + 1} / {TUTORIAL_STEPS.length}
        </p>
        <h2>{step.title}</h2>
        {step.body.map((p) => (
          <p key={p}>{p}</p>
        ))}
        <div className="tutorial-dots" aria-hidden="true">
          {TUTORIAL_STEPS.map((s, i) => (
            <span key={s.title} className={i === index ? 'on' : ''} />
          ))}
        </div>
        <div className="card-actions">
          {index > 0 && (
            <button className="ghost" onClick={back}>
              Back
            </button>
          )}
          <button ref={nextRef} onClick={next}>
            {last ? 'Finish' : 'Next'}
          </button>
          {!last && (
            <button className="ghost tutorial-skip" onClick={close}>
              Skip tour
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
