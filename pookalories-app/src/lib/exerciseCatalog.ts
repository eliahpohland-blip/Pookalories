export interface FitnessActivity {
  id: string;
  name: string;
  category: 'Kraft' | 'Ausdauer' | 'Cardio' | 'Alltag';
  met: number;
  equipment: 'bodyweight' | 'dumbbells' | 'gym' | 'any';
  description: string;
}

// Compact, bundled activity catalogue based on the 2024 Adult Compendium.
// MET is an activity-level estimate; an individual workout can differ substantially.
export const exerciseCatalog: FitnessActivity[] = [
  { id: 'strength-general', name: 'Krafttraining, moderat', category: 'Kraft', met: 3.5, equipment: 'gym', description: 'Mehrere Kraftübungen mit moderater Intensität' },
  { id: 'strength-circuit', name: 'Kraftzirkel', category: 'Kraft', met: 5.8, equipment: 'gym', description: 'Kraftzirkel mit kurzen Pausen' },
  { id: 'bodyweight-general', name: 'Bodyweight-Training', category: 'Kraft', met: 3.0, equipment: 'bodyweight', description: 'Kniebeugen, Ausfallschritte, Liegestütze und Core' },
  { id: 'bodyweight-vigorous', name: 'Intensives Bodyweight-Training', category: 'Kraft', met: 6.5, equipment: 'bodyweight', description: 'Dynamische Ganzkörperübungen mit hoher Intensität' },
  { id: 'calisthenics-moderate', name: 'Calisthenics, moderat', category: 'Kraft', met: 3.8, equipment: 'bodyweight', description: 'Körpergewichtstraining mit kontrolliertem Tempo' },
  { id: 'calisthenics-vigorous', name: 'Calisthenics, intensiv', category: 'Kraft', met: 7.5, equipment: 'bodyweight', description: 'Anspruchsvolle Eigengewichtsübungen' },
  { id: 'kettlebell', name: 'Kettlebell-Training', category: 'Kraft', met: 9.8, equipment: 'dumbbells', description: 'Dynamisches Kettlebell-Training' },
  { id: 'walking-easy', name: 'Spazierengehen', category: 'Alltag', met: 2.8, equipment: 'any', description: 'Lockeres Gehen' },
  { id: 'walking-brisk', name: 'Zügiges Gehen', category: 'Cardio', met: 4.8, equipment: 'any', description: 'Zügiges Gehen mit gleichmäßigem Tempo' },
  { id: 'hiking', name: 'Wandern', category: 'Cardio', met: 6.0, equipment: 'any', description: 'Wandern auf Wegen mit moderater Anstrengung' },
  { id: 'running-jog', name: 'Joggen', category: 'Cardio', met: 7.5, equipment: 'any', description: 'Lockeres bis moderates Joggen' },
  { id: 'running-fast', name: 'Laufen, zügig', category: 'Cardio', met: 9.8, equipment: 'any', description: 'Laufen mit höherem Tempo' },
  { id: 'cycling-leisure', name: 'Radfahren, locker', category: 'Cardio', met: 4.0, equipment: 'any', description: 'Radfahren in gemütlichem Tempo' },
  { id: 'cycling-moderate', name: 'Radfahren, moderat', category: 'Cardio', met: 6.8, equipment: 'any', description: 'Radfahren in moderatem Tempo' },
  { id: 'spin-bike', name: 'Indoor Cycling', category: 'Cardio', met: 9.0, equipment: 'gym', description: 'Spinning oder stationäres Rad mit hoher Intensität' },
  { id: 'rowing-moderate', name: 'Rudern, moderat', category: 'Cardio', met: 5.0, equipment: 'gym', description: 'Ruderergometer mit moderater Belastung' },
  { id: 'rowing-vigorous', name: 'Rudern, intensiv', category: 'Cardio', met: 7.3, equipment: 'gym', description: 'Ruderergometer mit hoher Belastung' },
  { id: 'swimming', name: 'Schwimmen', category: 'Cardio', met: 6.0, equipment: 'any', description: 'Schwimmen in moderatem Tempo' },
  { id: 'rope-skipping', name: 'Seilspringen', category: 'Cardio', met: 11.0, equipment: 'any', description: 'Seilspringen in gleichmäßigem Tempo' },
  { id: 'aerobic', name: 'Aerobic', category: 'Cardio', met: 7.3, equipment: 'any', description: 'Aerobes Training' },
  { id: 'stairs', name: 'Treppensteiger', category: 'Cardio', met: 9.3, equipment: 'gym', description: 'Treppensteiger oder Stairmill' },
  { id: 'basketball', name: 'Basketball', category: 'Cardio', met: 6.0, equipment: 'any', description: 'Basketballspiel' },
  { id: 'tennis', name: 'Tennis', category: 'Cardio', met: 6.8, equipment: 'any', description: 'Tennis im Einzel oder Doppel' },
  { id: 'dance', name: 'Tanzen', category: 'Cardio', met: 5.5, equipment: 'any', description: 'Tanzen mit moderater Intensität' },
];

export const getActivity = (id: string) => exerciseCatalog.find(item => item.id === id) ?? exerciseCatalog[0];

export function estimateActiveCalories(met: number, weightKg: number, durationMinutes: number): number {
  const safeMet = Math.max(1, Math.min(20, met));
  const safeWeight = Math.max(30, Math.min(250, weightKg));
  const safeDuration = Math.max(1, Math.min(300, durationMinutes));
  // Active energy excludes the approximate resting 1 MET baseline.
  return Math.round(Math.max(0, safeMet - 1) * safeWeight * safeDuration / 60);
}
