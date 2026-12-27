import type { ReactNode } from 'react';
import { FORMATIONS } from '../../engine';
import type { FormationId, Mentality, Pressing, TacticalDials, Tactics, Tempo, Width } from '../../engine';
import { Segmented } from './basics';

const FORMATION_OPTIONS = (Object.keys(FORMATIONS) as FormationId[]).map((f) => ({ value: f, label: f }));
const MENTALITIES: Array<{ value: Mentality; label: string }> = [
  { value: 'PARK_THE_BUS', label: 'Park bus' }, { value: 'DEFENSIVE', label: 'Def' }, { value: 'BALANCED', label: 'Bal' },
  { value: 'ATTACKING', label: 'Att' }, { value: 'ALL_OUT_ATTACK', label: 'All out' },
];
const PRESSING: Array<{ value: Pressing; label: string }> = [{ value: 'LOW', label: 'Low' }, { value: 'MEDIUM', label: 'Medium' }, { value: 'HIGH', label: 'High' }];
const TEMPO: Array<{ value: Tempo; label: string }> = [{ value: 'SLOW', label: 'Slow' }, { value: 'NORMAL', label: 'Normal' }, { value: 'FAST', label: 'Fast' }];
const WIDTH: Array<{ value: Width; label: string }> = [{ value: 'NARROW', label: 'Narrow' }, { value: 'NORMAL', label: 'Normal' }, { value: 'WIDE', label: 'Wide' }];

/** Formation and the four tactical dials, used before a match and during one. */
export function TacticControls({ tactics: t, disabled, onFormation, onDials }: {
  tactics: Tactics; disabled?: boolean; onFormation: (formation: FormationId) => void; onDials: (dials: TacticalDials) => void;
}) {
  const dial = (label: string, control: ReactNode) => <div><p className="mb-1 text-sm text-muted">{label}</p>{control}</div>;
  return (
    <>
      {dial('Formation', <Segmented wrap label="Formation" options={FORMATION_OPTIONS} value={t.formation} disabled={disabled} onChange={onFormation} />)}
      {dial('Mentality', <Segmented label="Mentality" options={MENTALITIES} value={t.mentality} disabled={disabled} onChange={(mentality) => onDials({ mentality })} />)}
      {dial('Pressing', <Segmented label="Pressing" options={PRESSING} value={t.pressing} disabled={disabled} onChange={(pressing) => onDials({ pressing })} />)}
      {dial('Tempo', <Segmented label="Tempo" options={TEMPO} value={t.tempo} disabled={disabled} onChange={(tempo) => onDials({ tempo })} />)}
      {dial('Width', <Segmented label="Width" options={WIDTH} value={t.width} disabled={disabled} onChange={(width) => onDials({ width })} />)}
    </>
  );
}
