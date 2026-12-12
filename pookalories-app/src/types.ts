export type MealType = 'Frühstück' | 'Mittagessen' | 'Abendessen' | 'Snack';
export type ThemeMode = 'light' | 'dark';
export type DashboardLayout = 'balanced' | 'compact' | 'focus';
export type ChatRole = 'user' | 'assistant';

export interface Profile {
  id: 'local';
  displayName: string;
  calorieGoal: number;
  proteinGoalG: number;
  carbsGoalG: number;
  fatGoalG: number;
  waterGoalMl: number;
  createdAt: string;
  updatedAt: string;
}

export interface FoodProduct {
  id?: number;
  source: 'open-food-facts' | 'custom';
  sourceId?: string;
  barcode?: string;
  name: string;
  brand?: string;
  kcalPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
  fiberPer100g?: number;
  dataQuality?: 'high' | 'medium' | 'low';
  isFavorite?: boolean;
  portionGrams?: number;
  aliases?: string[];
  updatedAt: string;
}

export interface MealEstimateComponent {
  id: string;
  foodName: string;
  grams: number;
  portionDescription: string;
  portionWasEstimated: boolean;
  confidencePercent: number;
  kcalPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface MealEstimate {
  components: MealEstimateComponent[];
  unmatched: string[];
  confidencePercent: number;
  confidenceLabel: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface DiaryEntry {
  id: string;
  date: string;
  meal: MealType;
  foodName: string;
  foodSource: FoodProduct['source'];
  grams: number;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  createdAt: string;
  entryType?: 'single-food' | 'estimated-meal';
  inputDescription?: string;
  confidencePercent?: number;
  confidenceKind?: 'database-quality' | 'portion-estimate';
  confidenceNote?: string;
  components?: MealEstimateComponent[];
}

export interface WaterEntry {
  id: string;
  date: string;
  amountMl: number;
  createdAt: string;
}

export interface WeightEntry {
  id: string;
  date: string;
  weightKg: number;
  note?: string;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: string;
}

export interface AppPreferences {
  id: 'local';
  theme: ThemeMode;
  dashboardLayout?: DashboardLayout;
}

export interface DailyTotals {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface CommunityState {
  coins: number;
  xp: number;
  ownedItems: string[];
  equippedItem: string;
  equippedItems?: Partial<Record<'head' | 'face' | 'outfit' | 'effect', string>>;
  dailyScores: Record<string, number>;
  actions: Record<string, string[]>;
}

export interface ExportPayload {
  schemaVersion: 3;
  exportedAt: string;
  profile: Profile;
  preferences: AppPreferences;
  diaryEntries: DiaryEntry[];
  waterEntries: WaterEntry[];
  weightEntries: WeightEntry[];
  chatMessages: ChatMessage[];
  savedFoods: FoodProduct[];
  trainingPreferences: TrainingPreferences;
  trainingPlan: TrainingPlan | null;
  workoutSessions: WorkoutSession[];
  communityState?: CommunityState;
  stepSummaries?: DailyStepSummary[];
}


export type TrainingGoal = 'fitness' | 'muscle' | 'strength' | 'endurance';
export type TrainingExperience = 'beginner' | 'intermediate' | 'advanced';
export type TrainingEquipment = 'bodyweight' | 'dumbbells' | 'gym';

export interface TrainingPreferences {
  id: 'local';
  goal: TrainingGoal;
  experience: TrainingExperience;
  daysPerWeek: number;
  sessionMinutes: number;
  equipment: TrainingEquipment;
  bodyWeightKg: number;
  notes?: string;
  updatedAt: string;
}

export interface PlannedExercise {
  id: string;
  activityId: string;
  name: string;
  sets: number;
  reps: string;
  restSeconds: number;
}

export interface PlannedWorkout {
  id: string;
  dayNumber: number;
  title: string;
  focus: string;
  durationMinutes: number;
  exercises: PlannedExercise[];
}

export interface TrainingPlan {
  id: 'current';
  generatedAt: string;
  preferences: TrainingPreferences;
  sessions: PlannedWorkout[];
}

export interface WorkoutSession {
  id: string;
  date: string;
  planId?: string;
  plannedWorkoutId?: string;
  title: string;
  focus: string;
  durationMinutes: number;
  met: number;
  bodyWeightKg: number;
  activeKcal: number;
  completedAt: string;
}

export interface DailyStepSummary {
  id: string;
  date: string;
  steps: number;
  source: string;
  updatedAt: string;
}
