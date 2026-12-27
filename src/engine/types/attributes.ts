export interface PlayerAttributes {
  // Physical (4)
  pace: number;       // Sprint speed, breakaways, defensive recovery
  stamina: number;    // 90-min energy pool & fatigue resistance
  strength: number;   // Physical & aerial duels, holding up play
  agility: number;    // Acceleration, sharp turns, dribbling balance, GK dives

  // Technical (8)
  finishing: number;  // Composure & shot accuracy inside the penalty box
  longShots: number;  // Shot power & accuracy outside the penalty box
  heading: number;    // Aerial accuracy & defensive clearances from crosses/corners
  passing: number;    // Short & medium pass execution under pressure
  crossing: number;   // Delivery quality from wide areas & corners
  dribbling: number;  // 1v1 take-ons & close control
  tackling: number;   // Standing/sliding tackles & ball recovery
  setPieces: number;  // Free kicks, penalties, and corner delivery precision

  // Mental (3)
  vision: number;     // Spotting through balls & creative passes
  positioning: number;// Off-the-ball movement, defensive shape, GK angles
  decisions: number;  // Action selection under pressure, composure, avoiding fouls

  // Goalkeeping (2)
  reflexes: number;   // Shot-stopping reactions & 1v1 saves
  handling: number;   // Catching, claiming crosses, minimizing rebounds
}

export const ATTRIBUTE_KEYS = [
  'pace', 'stamina', 'strength', 'agility',
  'finishing', 'longShots', 'heading', 'passing',
  'crossing', 'dribbling', 'tackling', 'setPieces',
  'vision', 'positioning', 'decisions',
  'reflexes', 'handling',
] as const;

export type AttributeKey = (typeof ATTRIBUTE_KEYS)[number];
