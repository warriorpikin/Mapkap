'use client';

import type { CampusConfig, CampusDataset, UniversityConfig } from '@kampusone/map-engine';
import { useCallback, useEffect, useRef, useState } from 'react';
import { campusOne, type Editor } from '@/lib/editor';
import { Icon } from '../ui/Icon';

interface LeftOut {
  key: string;
  name: string;
  why: string;
  fix?: 'verify';
}
interface Check {
  published: boolean;
  stamp?: string;
  added: number;
  updated: number;
  paths: number;
  joined: number;
  buildings: number;
  boundary: boolean;
  left: number;
  removing: number;
  removingNames?: string[];
  leftOut: LeftOut[];
}
type Step = { at: 'saving' | 'checking' | 'deploying' } | { at: 'ready'; check: Check } | { at: 'done'; check: Check } | { at: 'failed'; error: string; again: 'check' | 'close' };

const count = (n: number, one: string, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
/** The app needs shapes and names. Photos and notes stay in Mapkap, which keeps the request small. */
const forApp = (dataset: CampusDataset) => ({
  type: 'FeatureCollection' as const,
  features: dataset.features.map((f) => ({ type: 'Feature' as const, geometry: f.geometry, properties: { ...f.properties, photos: undefined, info: undefined, updatedAt: undefined } })),
});

/**
 * One button from the drawing to the app: it saves, shows exactly what students
 * will see change, and publishes only that.
 */
export function DeploySheet({
  university,
  campus,
  editor,
  unsaved,
  save,
  dataset,
  onMarkChecked,
  onShow,
  onClose,
}: {
  university: UniversityConfig;
  campus: CampusConfig;
  editor: Editor;
  unsaved: number;
  /** Saves for the team. Resolves to an error, or null when everything is saved. */
  save: () => Promise<string | null>;
  dataset: () => CampusDataset | null;
  onMarkChecked: (ids: string[]) => void;
  onShow: (id: string) => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<Step>({ at: unsaved ? 'saving' : 'checking' });
  const running = useRef(false);

  const check = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setStep({ at: 'saving' });
    const problem = await save();
    if (problem) {
      running.current = false;
      setStep({ at: 'failed', error: problem, again: 'check' });
      return;
    }
    setStep({ at: 'checking' });
    const map = dataset();
    const r = map ? await campusOne<Check>(`map-editor/campuses/${campus.platformId}/deploy`, { dataset: forApp(map) }) : ({ ok: false, status: 0, error: 'The map is still loading. Try again.' } as const);
    running.current = false;
    setStep(r.ok ? { at: 'ready', check: r.data } : { at: 'failed', error: r.error, again: 'check' });
  }, [save, dataset, campus.platformId]);

  useEffect(() => {
    box.current?.showModal();
    void check();
    // Runs once when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const deploy = async (stamp: string) => {
    const map = dataset();
    if (!map || running.current) return;
    running.current = true;
    setStep({ at: 'deploying' });
    const r = await campusOne<Check>(`map-editor/campuses/${campus.platformId}/deploy`, { dataset: forApp(map), publish: { stamp } });
    running.current = false;
    setStep(r.ok ? { at: 'done', check: r.data } : { at: 'failed', error: r.error, again: 'check' });
  };

  const busy = step.at === 'saving' || step.at === 'checking' || step.at === 'deploying';
  const c = step.at === 'ready' || step.at === 'done' ? step.check : null;
  const fixable = c?.leftOut.filter((x) => x.fix === 'verify') ?? [];
  const nothing = !!c && !c.added && !c.updated && !c.paths && !c.buildings && !c.boundary && !c.removing;
  return (
    <dialog
      ref={box}
      className="sheet"
      aria-labelledby="deploy-title"
      onCancel={(e) => {
        if (step.at === 'deploying') e.preventDefault();
      }}
      onClose={onClose}
    >
      <header>
        <div>
          <h2 id="deploy-title">{step.at === 'done' ? 'Live in the app' : 'Deploy live'}</h2>
          <p className="muted small">
            {university.shortName} · {campus.name}
          </p>
        </div>
        <button className="icon-btn" onClick={() => box.current?.close()} disabled={step.at === 'deploying'} aria-label="Close">
          <Icon name="close" />
        </button>
      </header>
      <div className="sheet-body" aria-live="polite">
        {busy && (
          <p className="connect-line">
            <span className="spinner" />
            {step.at === 'saving' ? 'Saving your changes…' : step.at === 'checking' ? 'Checking this map against the app…' : 'Putting it live…'}
          </p>
        )}
        {step.at === 'failed' && (
          <div className="notice notice-danger">
            <Icon name="alert" size={16} />
            <span>{step.error}</span>
          </div>
        )}
        {step.at === 'done' && <p>Students see this map the next time they open it. Nobody has to update the app.</p>}
        {c && (
          <ul className="change-list">
            {c.added > 0 && <li>{step.at === 'done' ? 'Added' : 'Adds'} {count(c.added, 'place')}</li>}
            {c.updated > 0 && <li>{step.at === 'done' ? 'Updated' : 'Updates'} {count(c.updated, 'place')}</li>}
            {c.buildings > 0 && <li>{count(c.buildings, 'building shape')}</li>}
            {c.paths > 0 && (
              <li>
                {count(c.paths, 'path')}
                {c.joined < c.paths ? `, ${c.paths - c.joined} not joined to a road yet, so directions can’t use ${c.paths - c.joined === 1 ? 'it' : 'them'}` : ', all used for directions'}
              </li>
            )}
            {c.boundary && <li>The campus outline</li>}
            {c.removing > 0 && (
              <li className="change-remove">
                {step.at === 'done' ? 'Removed' : 'Removes'} {count(c.removing, 'place')}
                {c.removingNames?.length ? `: ${c.removingNames.slice(0, 6).join(', ')}${c.removing > 6 ? '…' : ''}` : ''}
              </li>
            )}
            {nothing && <li>Nothing to put live yet. Draw a place, building or path first.</li>}
          </ul>
        )}
        {step.at === 'ready' && c && c.leftOut.length > 0 && (
          <details className="left-out" open={c.leftOut.length <= 4}>
            <summary>{count(c.left, 'item')} will be left out</summary>
            {fixable.length > 0 && (
              <div className="left-fix">
                <p className="small">The app already has checked positions for {count(fixable.length, 'of these places', 'of these places')}. If yours are right, use them instead.</p>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    onMarkChecked(fixable.map((x) => x.key));
                    // The dataset updates first, then the check runs again on it.
                    setTimeout(() => void check(), 60);
                  }}
                >
                  <Icon name="check" size={14} /> I’ve checked them, use mine
                </button>
              </div>
            )}
            <ul>
              {c.leftOut.slice(0, 60).map((x) => (
                <li key={x.key + x.why}>
                  <button
                    className="link-btn"
                    onClick={() => {
                      box.current?.close();
                      onShow(x.key);
                    }}
                  >
                    {x.name}
                  </button>
                  <span className="small muted"> {x.why}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
        {step.at === 'ready' && !editor.canDeploy && <p className="small muted">Your link can save. Ask the person who sent it to press Deploy live.</p>}
      </div>
      <footer>
        {step.at === 'failed' && (
          <button className="btn btn-primary btn-lg" onClick={() => void check()}>
            Try again
          </button>
        )}
        {step.at === 'ready' && (
          <button className="btn btn-primary btn-lg" onClick={() => void deploy(step.check.stamp!)} disabled={!editor.canDeploy || nothing || !step.check.stamp}>
            Deploy live
          </button>
        )}
        {step.at === 'done' && (
          <button className="btn btn-primary btn-lg" onClick={() => box.current?.close()}>
            Keep editing
          </button>
        )}
      </footer>
    </dialog>
  );
}
