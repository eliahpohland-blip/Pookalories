import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';

type TutorialStep = {
  page: string;
  target: string;
  title: string;
  description: string;
};

const steps: TutorialStep[] = [
  {
    page: 'dashboard',
    target: '[data-pookalories-tour="header"]',
    title: 'Willkommen bei Pookalories!',
    description: 'Hier findest du deinen persönlichen Überblick. Von hier aus gelangst du zu deinen wichtigsten Bereichen und siehst immer, auf welchen Tag sich deine Daten beziehen.',
  },
  {
    page: 'dashboard',
    target: '[data-pookalories-tour="calories"]',
    title: 'Dein Tagesziel auf einen Blick',
    description: 'Der Kalorienring zeigt dir, wie viel du bereits getrackt hast und wie viel noch zu deinem Tagesziel fehlt. Deine Makros und Fortschritte findest du direkt darunter.',
  },
  {
    page: 'dashboard',
    target: '[data-pookalories-tour="week"]',
    title: 'Deine Tracking-Woche',
    description: 'Wechsle hier zwischen den Tagen. Markierte Tage enthalten Einträge. Du kannst auch vergangene Tage öffnen und dort nachträglich Mahlzeiten ergänzen.',
  },
  {
    page: 'diary',
    target: '[data-pookalories-tour="diary-intro"]',
    title: 'Dein Ernährungstagebuch',
    description: 'Im Tagebuch beschreibst du deine Mahlzeit oder nutzt Foto, Diktat und Barcode. Pookie hilft dir bei der Schätzung – bevor du etwas speicherst, kannst du die Angaben prüfen.',
  },
  {
    page: 'dashboard',
    target: 'navigation',
    title: 'Alle Bereiche an einem Ort',
    description: 'Über die Navigation wechselst du zwischen Tagebuch, Training, Activity, Lebensmitteln, Freunden, Rezepten und deinen Einstellungen.',
  },
  {
    page: 'dashboard',
    target: '[data-pookalories-tour="quick-add"]',
    title: 'Der Schnellzugriff',
    description: 'Mit dem Plus öffnest du jederzeit die Schnellaktionen: Mahlzeit tracken, Foto aufnehmen, diktieren, Barcode scannen oder Lebensmittel suchen.',
  },
];

type Props = {
  currentPage: string;
  onNavigate: (page: string) => void;
  onComplete: () => void | Promise<void>;
};

type Spotlight = { top: number; left: number; width: number; height: number };

export default function AppTutorial({ currentPage, onNavigate, onComplete }: Props) {
  const [index, setIndex] = useState(0);
  const [spotlight, setSpotlight] = useState<Spotlight | null>(null);
  const [placement, setPlacement] = useState<'top' | 'bottom'>('bottom');
  const step = steps[index];

  useEffect(() => {
    if (currentPage !== step.page) {
      setSpotlight(null);
      onNavigate(step.page);
      return;
    }

    let disposed = false;
    let timer = 0;
    let frame = 0;
    const isMobile = window.matchMedia('(max-width: 820px)').matches;
    const selector = step.target === 'navigation'
      ? (isMobile ? '[data-pookalories-tour="navigation-mobile"]' : '[data-pookalories-tour="navigation-sidebar"]')
      : step.target;
    const element = document.querySelector<HTMLElement>(selector);

    if (!element) {
      setSpotlight(null);
      setPlacement('bottom');
      return;
    }

    const initial = element.getBoundingClientRect();
    if (initial.top < 8 || initial.bottom > window.innerHeight - 110) {
      element.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    }

    const measure = () => {
      if (disposed) return;
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) {
        setSpotlight(null);
        return;
      }
      const pad = 7;
      const left = Math.max(8, rect.left - pad);
      const top = Math.max(8, rect.top - pad);
      const right = Math.min(window.innerWidth - 8, rect.right + pad);
      const bottom = Math.min(window.innerHeight - 8, rect.bottom + pad);
      setSpotlight({
        left,
        top,
        width: Math.max(28, right - left),
        height: Math.max(28, bottom - top),
      });
      setPlacement(rect.top > window.innerHeight * 0.55 ? 'top' : 'bottom');
    };

    frame = window.requestAnimationFrame(measure);
    timer = window.setTimeout(measure, 220);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(element);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      observer?.disconnect();
    };
  }, [index, currentPage, step, onNavigate]);

  const finish = () => { void onComplete(); };
  const next = () => {
    if (index >= steps.length - 1) finish();
    else setIndex(value => value + 1);
  };

  return <div className="app-tutorial-layer" role="dialog" aria-modal="true" aria-label="Pookalories Einführung">
    {spotlight
      ? <div className="app-tutorial-spotlight" style={{
          top: spotlight.top,
          left: spotlight.left,
          width: spotlight.width,
          height: spotlight.height,
        }}/>
      : <div className="app-tutorial-dim"/>}
    <section className={'app-tutorial-card placement-' + placement}>
      <div className="app-tutorial-card-top">
        <span className="app-tutorial-brand"><i>p.</i> Pookalories entdecken</span>
        <button type="button" className="app-tutorial-close" onClick={finish} aria-label="Tutorial überspringen"><X size={18}/></button>
      </div>
      <div className="app-tutorial-progress" aria-label={'Schritt ' + (index + 1) + ' von ' + steps.length}>
        <div><i style={{ width: (((index + 1) / steps.length) * 100) + '%' }}/></div>
        <span>{index + 1} / {steps.length}</span>
      </div>
      <h2>{step.title}</h2>
      <p>{step.description}</p>
      <div className="app-tutorial-actions">
        <button type="button" className="app-tutorial-skip" onClick={finish}>Überspringen</button>
        <div>
          {index > 0 && <button type="button" className="secondary-button app-tutorial-back" onClick={() => setIndex(value => Math.max(0, value - 1))}><ArrowLeft size={15}/> Zurück</button>}
          <button type="button" className="primary-button app-tutorial-next" onClick={next}>
            {index === steps.length - 1 ? <><Check size={16}/> Fertig</> : <>Weiter <ArrowRight size={16}/></>}
          </button>
        </div>
      </div>
      <small>Du kannst die Einführung jederzeit überspringen.</small>
    </section>
  </div>;
}
