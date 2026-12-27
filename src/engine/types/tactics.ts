import type { FormationId, Mentality, Position, Pressing, Tempo, Width } from './enums';

export interface FormationSlot {
  slotIndex: number;           // 0..10 (0 is always GK)
  role: Position;              // Tactical position required by slot
  baseX: number;               // Normalized 0..100 (home perspective, attacks -> 100)
  baseY: number;               // Normalized 0..100 (left touchline -> right touchline)
}

export interface SetPieceTakers {
  penaltyTakerId: string | null;
  freeKickTakerId: string | null;
  cornerTakerId: string | null;
}

export interface Tactics {
  formation: FormationId;
  lineupIds: string[];         // Exact length 11, aligned to formation slots (index 0 = GK)
  benchIds: string[];          // Up to 9 substitutes
  mentality: Mentality;
  pressing: Pressing;
  tempo: Tempo;
  width: Width;
  setPieceTakers: SetPieceTakers;
}
