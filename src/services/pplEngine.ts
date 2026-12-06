import { 
  Exercise, 
  WorkoutSession, 
  WorkoutExercise, 
  SetLog, 
  UserProfile, 
  BodyMeasurement,
  TrainingBlockInfo,
  WeeklyVolumeBlockPoint,
  OverloadMilestone,
  MajorMuscleGroup,
  MuscleGroupVolumePoint,
  MuscleGroupSummary,
  ExerciseLastPerformance,
  ExerciseOverloadRecord,
  WorkoutDifficultyLevel,
  WorkoutTimeConstraint,
  WorkoutEquipmentFilter,
  DailyReadinessAssessment,
  SleepQualityRating,
  StressLevelRating,
  MuscleSorenessRating,
  ReadinessTier
} from '../types';
import { exerciseSeedData } from '../data/exerciseSeed';
import { calculateProgramProgress, parseDateAtMidnight } from './dateUtils';
import { StorageService } from './storage';
import { RPECalculatorService } from './rpeService';

export interface AdaptiveWorkoutOptions {
  profile: UserProfile;
  history: WorkoutSession[];
  splitId?: string;
  difficultyLevel?: WorkoutDifficultyLevel; // 'easy' | 'standard' | 'hard'
  timeConstraint?: WorkoutTimeConstraint; // '10min' | '20min' | '30min' | 'full'
  equipment?: WorkoutEquipmentFilter; // 'all' | 'gym' | 'home' | 'dumbbells' | 'bodyweight' | 'cables' | 'machines'
  location?: 'gym' | 'home' | 'both';
  isAdaptiveReturn?: boolean;
  inactivityDays?: number;
  readiness?: DailyReadinessAssessment | null;
  customName?: string;
  customNameAr?: string;
  substitutionDetails?: {
    originalType?: string;
    originalName?: string;
    originalNameAr?: string;
    reason?: string;
    reasonAr?: string;
  };
}

export interface MuscleRecoveryState {
  muscleKey: string;
  name: string;
  nameAr: string;
  status: 'fresh' | 'recovering' | 'fatigued';
  recoveryScorePercent: number; // 0 to 100
  hoursSinceLastTrained: number;
  volumeLast72hKg: number;
  recommendedToTrain: boolean;
  advice: string;
  adviceAr: string;
}

export interface SmartSubstituteItem {
  exercise: Exercise;
  matchScore: number;
  reason: string;
  reasonAr: string;
  equipmentMatch: boolean;
  targetMuscleMatch: boolean;
  isLowerFatigue: boolean;
}

export interface SetRPEProgressionSuggestion {
  setNumber: number;
  lastWeight: number;
  lastReps: number;
  lastRpe: number;
  suggestedWeight: number;
  weightDelta: number;
  action: 'increase' | 'maintain' | 'decrease';
  reasonEn: string;
  reasonAr: string;
}

export interface ProgressionAdvice {
  recommendedWeight: number;
  recommendedReps: string;
  recommendedRpe: number;
  reason: string;
  reasonAr: string;
  status: 'increase' | 'maintain' | 'deload' | 'baseline';
  lastWeight?: number;
  lastReps?: number;
  lastAvgRpe?: number;
  weightDeltaKg?: number;
  estimated1RM?: number;
  setBySetSuggestions?: SetRPEProgressionSuggestion[];
}

export interface TransitionPhaseInfo {
  currentWeek: number;
  currentDayInWeek: number;
  totalProgramDay: number;
  totalDaysElapsed: number;
  cycleNumber: number;
  weekInCycle: number;
  startDate: string;
  formattedProgress: string;
  formattedProgressAr: string;
  phaseTitle: string;
  phaseTitleAr: string;
  focusDirectives: string[];
  focusDirectivesAr: string[];
  calorieAdjustment: string;
  calorieAdjustmentAr: string;
  cardioRecommendation: string;
  cardioRecommendationAr: string;
}

export interface WeeklyVolumeSession {
  id: string;
  date: string;
  dayName: string;
  dayNameAr: string;
  name: string;
  nameAr: string;
  type: string;
  volumeKg: number;
  setsCount: number;
  completed: boolean;
}

export interface WeeklyVolumeInfo {
  currentWeekVolumeKg: number;
  currentWeekVolumeTons: number;
  previousWeekVolumeKg: number;
  volumeDeltaKg: number;
  volumeDeltaPercent: number;
  totalSetsCompleted: number;
  totalRepsCompleted: number;
  workoutsInWeekCount: number;
  avgVolumePerWorkoutKg: number;
  status: 'overload_achieved' | 'steady_maintenance' | 'volume_deload' | 'baseline';
  statusBadge: string;
  statusBadgeAr: string;
  feedback: string;
  feedbackAr: string;
  sessionBreakdown: WeeklyVolumeSession[];
}

export const PPLEngine = {
  // Get all exercises
  getAllExercises(): Exercise[] {
    return exerciseSeedData.map(e => ({
      ...e,
      videoId: e.videoId || e.youtubeVideoId || 'rT7DgCr-3pg',
      videoSearchKeyword: e.videoSearchKeyword || e.name,
      videoProvider: e.videoProvider || 'youtube',
      videoReferenceStatus: e.videoReferenceStatus || 'verified',
    }));
  },

  getExerciseById(id: string): Exercise | undefined {
    const raw = exerciseSeedData.find(e => e.id === id);
    if (!raw) return undefined;
    return {
      ...raw,
      videoId: raw.videoId || raw.youtubeVideoId || 'rT7DgCr-3pg',
      videoSearchKeyword: raw.videoSearchKeyword || raw.name,
      videoProvider: raw.videoProvider || 'youtube',
      videoReferenceStatus: raw.videoReferenceStatus || 'verified',
    };
  },

  // Get alternative or substitute exercises in same muscle group/category
  getAlternativeExercises(exerciseId: string): Exercise[] {
    const current = this.getExerciseById(exerciseId);
    if (!current) return [];
    return exerciseSeedData.filter(
      e => e.id !== exerciseId && (e.category === current.category || e.primaryMuscle === current.primaryMuscle)
    );
  },

  // Determine today's PPL phase based on history and training days
  getTodayPPLPhase(history: WorkoutSession[], profile: UserProfile): 'push' | 'pull' | 'legs' | 'rest_active' {
    const completedWorkouts = history.filter(w => w.completed);
    if (completedWorkouts.length === 0) return 'push';

    const lastWorkout = completedWorkouts[0];
    const today = new Date().toISOString().split('T')[0];

    // If today already has a completed workout, show rest or next
    if (lastWorkout.date === today) {
      return 'rest_active';
    }

    const lastType = lastWorkout.type;
    if (lastType === 'push') return 'pull';
    if (lastType === 'pull') return 'legs';
    if (lastType === 'legs') {
      // Depending on frequency (e.g., 4 days vs 6 days)
      if (profile.trainingDaysPerWeek <= 4) {
        return 'rest_active';
      }
      return 'push';
    }

    return 'push';
  },

  // Build a complete, structured daily workout session (Adaptive)
  buildDailyWorkout(
    profile: UserProfile, 
    history: WorkoutSession[],
    difficultyLevel: WorkoutDifficultyLevel = 'standard',
    timeConstraint: WorkoutTimeConstraint = 'full',
    equipment: WorkoutEquipmentFilter = 'all'
  ): WorkoutSession {
    const phase = this.getTodayPPLPhase(history, profile);
    return this.buildAdaptiveWorkout({
      profile,
      history,
      splitId: phase,
      difficultyLevel,
      timeConstraint,
      equipment,
      location: profile.preferredLocation,
    });
  },

  // Calculate Daily Readiness from Sleep, Stress, and Muscle Soreness
  calculateDailyReadiness(answers: {
    sleepQuality: SleepQualityRating;
    stressLevel: StressLevelRating;
    muscleSoreness: MuscleSorenessRating;
    soreMuscleGroups?: string[];
    sleepHoursEstimated?: number;
    notes?: string;
  }): DailyReadinessAssessment {
    const today = new Date().toISOString().split('T')[0];

    // 1. Sleep Quality Score (0-100, 40% weighting)
    const sleepScores: Record<SleepQualityRating, number> = {
      optimal: 100,
      good: 82,
      fair: 55,
      poor: 25,
    };
    const sleepScore = sleepScores[answers.sleepQuality] ?? 70;

    // 2. Stress Level Score (inverted: low stress = high recovery, 30% weighting)
    const stressScores: Record<StressLevelRating, number> = {
      low: 100,
      moderate: 75,
      high: 45,
      extreme: 15,
    };
    const stressScore = stressScores[answers.stressLevel] ?? 70;

    // 3. Muscle Soreness Score (inverted: none = high recovery, 30% weighting)
    const sorenessScores: Record<MuscleSorenessRating, number> = {
      none: 100,
      mild: 80,
      moderate: 50,
      severe: 20,
    };
    const sorenessScore = sorenessScores[answers.muscleSoreness] ?? 70;

    // Composite Weighted Score (0 - 100)
    const compositeScore = Math.min(100, Math.max(0, Math.round(
      sleepScore * 0.40 + stressScore * 0.30 + sorenessScore * 0.30
    )));

    // Categorize tier & establish PPLEngine parameters
    let tier: ReadinessTier = 'moderate';
    let intensityAdj = 0;
    let setsMod = 0;
    let rpeMod = 0;
    let restMod = 0;
    let titleEn = '';
    let titleAr = '';
    let descEn = '';
    let descAr = '';
    let pplActionEn = '';
    let pplActionAr = '';
    let recModalityEn = '';
    let recModalityAr = '';

    if (compositeScore >= 80) {
      tier = 'optimal';
      intensityAdj = 5;
      setsMod = 0;
      rpeMod = 0.5;
      restMod = 0;
      titleEn = 'Prime Readiness • High Output Green Light';
      titleAr = 'جاهزية قصوى • الضوء الأخضر لأعلى أداء';
      descEn = 'Muscles, central nervous system, and systemic recovery are in an optimal state. Prime day to push progressive overload and challenge personal records.';
      descAr = 'الجهاز العصبي والعضلات في أتم الجاهزية والاستشفاء. يوم مثالي لتطبيق الحمل التدريبي المتدرج ومحاولة كسر أرقامك الشخصية.';
      pplActionEn = 'Full prescribed volume • Target RPE 8.0-9.0 • Green light for progressive overload attempts';
      pplActionAr = 'الحجم التدريبي الكامل متاح • استهداف RPE 8.0-9.0 • الضوء الأخضر لزيادة الأوزان والتحدي';
      recModalityEn = 'Push top sets with intensity, focus on progressive resistance.';
      recModalityAr = 'تنفيذ المجموعات بشدة عالية مع التركيز على رفع الأوزان تدريجياً.';
    } else if (compositeScore < 55) {
      tier = 'low';
      intensityAdj = -10;
      setsMod = -1;
      rpeMod = -1.5;
      restMod = 30;
      titleEn = 'Fatigue Mitigation • Auto-Regulation Deload (-10%)';
      titleAr = 'تخفيف الإجهاد • معايرة استشفائية (-10% أوزان)';
      descEn = 'Elevated systemic fatigue detected from poor sleep, elevated stress, or acute muscle soreness. Training intensity is scaled down to prevent CNS burnout and joint strain.';
      descAr = 'تم رصد إجهاد مرتفع ناتج عن قلة النوم، ضغط عصبي، أو إجهاد عضلي. تم تخفيف شدة التدريب بنسبة 10% وتمديد فترات الراحة لحماية المفاصل والجهاز العصبي.';
      pplActionEn = 'Target weights -10% • Sets -1 on heavy compounds • Target RPE 6.5-7.0 • Rest intervals +30s';
      pplActionAr = 'تخفيف الأوزان -10% • إنقاص مجموعة من التمارين المركبة • استهداف RPE 6.5-7.0 • زيادة فترات الراحة +30 ثانية';
      recModalityEn = 'Emphasize smooth tempo, full range of motion, and joint-friendly execution.';
      recModalityAr = 'التركيز على النزول البطيء المحكوم، المدى الحركي الكامل، وتجنب الفشل العضلي التام.';
    } else {
      tier = 'moderate';
      intensityAdj = 0;
      setsMod = 0;
      rpeMod = 0;
      restMod = 0;
      titleEn = 'Balanced Baseline • Standard Hypertrophy';
      titleAr = 'مستوى متوازن • الحجم البنائي القياسي';
      descEn = 'Good baseline recovery. Proceed with the planned workout volume, standard rest intervals, and controlled form.';
      descAr = 'مستوى استشفاء معتاد ومناسب. استمر في التدريب وفق الخطة القياسية المعتمدة للأوزان والمجموعات.';
      pplActionEn = 'Standard 3-4 sets per exercise • Target RPE 8.0 • Standard 90s rest';
      pplActionAr = 'المجموعات القياسية 3-4 مجموعات • جهد مستهدف 8.0 • راحة 90 ثانية معتادة';
      recModalityEn = 'Balanced hypertrophy and standard progressive overload.';
      recModalityAr = 'حجم تدريبي متوازن وحمل تدريبي تدريجي معتاد.';
    }

    return {
      id: `readiness_${today}_${Date.now()}`,
      date: today,
      timestamp: Date.now(),
      sleepQuality: answers.sleepQuality,
      sleepHoursEstimated: answers.sleepHoursEstimated,
      stressLevel: answers.stressLevel,
      muscleSoreness: answers.muscleSoreness,
      soreMuscleGroups: answers.soreMuscleGroups || [],
      notes: answers.notes,
      readinessScore: compositeScore,
      readinessTier: tier,
      intensityAdjustmentPercent: intensityAdj,
      setsModifier: setsMod,
      rpeModifier: rpeMod,
      restSecondsModifier: restMod,
      titleEn,
      titleAr,
      descriptionEn: descEn,
      descriptionAr: descAr,
      pplActionDirectiveEn: pplActionEn,
      pplActionDirectiveAr: pplActionAr,
      recommendedModalityEn: recModalityEn,
      recommendedModalityAr: recModalityAr,
    };
  },

  // Dynamically calibrate an existing WorkoutSession with readiness assessment
  applyReadinessIntensityAdjustment(session: WorkoutSession, readiness: DailyReadinessAssessment): WorkoutSession {
    const isLow = readiness.readinessTier === 'low';
    const isOptimal = readiness.readinessTier === 'optimal';

    const updatedExercises: WorkoutExercise[] = (session.exercises || []).map((ex) => {
      let baseSets = ex.sets || [];
      let newSets = [...baseSets];

      if (isLow && newSets.length > 2) {
        newSets = newSets.slice(0, newSets.length - 1);
      }

      newSets = newSets.map((s) => {
        let adjWeight = s.targetWeight || s.actualWeight || 0;
        let adjRpe = s.rpe || 8;

        if (isLow) {
          adjWeight = Math.max(0, Math.round((adjWeight * 0.90) / 2.5) * 2.5);
          adjRpe = Math.max(6.0, adjRpe - 1.5);
        } else if (isOptimal) {
          adjRpe = Math.min(9.5, adjRpe + 0.5);
        }

        return {
          ...s,
          targetWeight: adjWeight,
          actualWeight: adjWeight,
          rpe: adjRpe,
        };
      });

      let rest = ex.restSeconds || 90;
      if (isLow) rest += 30;

      return {
        ...ex,
        sets: newSets,
        restSeconds: rest,
        targetRpe: isLow ? Math.max(6.0, (ex.targetRpe || 8) - 1.5) : (ex.targetRpe || 8),
      };
    });

    let newName = session.name;
    let newNameAr = session.nameAr;

    // Clean prior tags
    newName = newName.replace(/ • (Readiness Scaled \(.*?\)|Peak Readiness)/g, '');
    newNameAr = newNameAr.replace(/ • (معدل بالجاهزية \(.*?\)|ذروة الجاهزية)/g, '');

    if (isLow) {
      newName += ' • Readiness Scaled (-10% Deload)';
      newNameAr += ' • معدل بالجاهزية (-10% تخفيف)';
    } else if (isOptimal) {
      newName += ' • Peak Readiness';
      newNameAr += ' • ذروة الجاهزية';
    }

    return {
      ...session,
      name: newName,
      nameAr: newNameAr,
      exercises: updatedExercises,
      dailyReadiness: readiness,
    };
  },

  // Core Adaptive Workout Generation Engine
  buildAdaptiveWorkout(options: AdaptiveWorkoutOptions): WorkoutSession {
    const {
      profile,
      history,
      splitId = 'push',
      difficultyLevel = 'standard',
      timeConstraint = 'full',
      equipment = 'all',
      location = profile.preferredLocation,
      isAdaptiveReturn = false,
      inactivityDays = 0,
      readiness,
      customName,
      customNameAr,
      substitutionDetails,
    } = options;

    const today = new Date().toISOString().split('T')[0];
    const isHome = location === 'home' || equipment === 'home';

    // Daily readiness auto-regulation lookup:
    // If readiness is explicitly provided (or null), use that; otherwise pull today's saved check-in
    const effectiveReadiness: DailyReadinessAssessment | null = 
      readiness !== undefined ? readiness : StorageService.getTodayDailyReadiness();

    const hasLowReadiness = effectiveReadiness?.readinessTier === 'low';
    const hasOptimalReadiness = effectiveReadiness?.readinessTier === 'optimal';

    // Base Split Names & Definitions
    const splitMeta: Record<string, { name: string; nameAr: string; type: any }> = {
      push: { name: 'Push Session (Chest, Shoulders, Triceps)', nameAr: 'تمرينة دفع (الصدر، الأكتاف، الترايسبس)', type: 'push' },
      pull: { name: 'Pull Session (Back, Rear Delts, Biceps)', nameAr: 'تمرينة سحب (الظهر، الكتف الخلفي، البايسبس)', type: 'pull' },
      legs: { name: 'Legs Session (Quads, Hamstrings, Calves)', nameAr: 'تمرينة أرجل (الفخذ الأمامي والخلفي والسمانة)', type: 'legs' },
      shoulders_arms: { name: 'Shoulders & Arms Hypertrophy', nameAr: 'تمرين أكتاف وذراعين متخصص', type: 'shoulders_arms' },
      upper: { name: 'Upper Body Power & Hypertrophy', nameAr: 'تمرين جزء علوي شامل', type: 'upper' },
      lower: { name: 'Lower Body & Posterior Chain', nameAr: 'تمرين جزء سفلي وسلسلة خلفية', type: 'lower' },
      full_body: { name: 'Full Body Functional & Hypertrophy', nameAr: 'تمرين شامل لكامل الجسم', type: 'full_body' },
      rest_active: { name: 'Active Recovery & Core Mobility', nameAr: 'استشفاء نشط، كور ومرونة', type: 'rest_active' },
      cardio_conditioning: { name: 'Low-Impact Zone 2 Cardio (Bike & Walk)', nameAr: 'كارديو منخفض الصدمات (دراجة ومشي)', type: 'cardio' },
    };

    const currentMeta = splitMeta[splitId] || splitMeta.push;
    let finalSessionName = customName || currentMeta.name;
    let finalSessionNameAr = customNameAr || currentMeta.nameAr;

    if (difficultyLevel === 'easy') {
      finalSessionName += ' • Light / Level 1';
      finalSessionNameAr += ' • المستوى 1 (خفيف / مرن)';
    } else if (difficultyLevel === 'hard') {
      finalSessionName += ' • Advanced / Level 3';
      finalSessionNameAr += ' • المستوى 3 (متقدم / مكثف)';
    }

    if (isAdaptiveReturn) {
      finalSessionName = `Adaptive Return: ${finalSessionName}`;
      finalSessionNameAr = `عودة تدريجية: ${finalSessionNameAr}`;
    }

    if (hasLowReadiness) {
      finalSessionName += ' • Readiness Scaled (-10% Deload)';
      finalSessionNameAr += ' • معدل بالجاهزية (-10% أوزان)';
    } else if (hasOptimalReadiness) {
      finalSessionName += ' • Peak Readiness';
      finalSessionNameAr += ' • ذروة الجاهزية';
    }

    // Helper to filter exercises by equipment constraints
    const matchesEquipment = (ex: Exercise): boolean => {
      const eq = ex.equipment.toLowerCase();
      if (equipment === 'all') {
        if (isHome) {
          return eq.includes('dumbbell') || eq.includes('bodyweight') || eq.includes('band') || eq.includes('mat') || eq.includes('towel');
        }
        return true;
      }
      if (equipment === 'gym') return true;
      if (equipment === 'home') {
        return eq.includes('dumbbell') || eq.includes('bodyweight') || eq.includes('band') || eq.includes('mat');
      }
      if (equipment === 'dumbbells') return eq.includes('dumbbell');
      if (equipment === 'bodyweight') return eq.includes('bodyweight') || eq.includes('pull-up') || eq.includes('dip') || eq.includes('mat');
      if (equipment === 'cables') return eq.includes('cable') || eq.includes('pulldown') || eq.includes('pulley');
      if (equipment === 'machines') return eq.includes('machine') || eq.includes('press') || eq.includes('curl') || eq.includes('extension') || eq.includes('cable');
      return true;
    };

    // Curate candidate exercises per split — DISTINCT exercise lineups for Easy, Standard, and Advanced
    let rawExercises: Exercise[] = [];

    if (splitId === 'push') {
      if (difficultyLevel === 'easy') {
        // Easy Level 1: Joint, Shoulder & Lower-Back Safe (Cables & Machines — zero axial spinal load or shoulder impingement)
        const e1 = isHome ? this.getExerciseById('push_pushups') : this.getExerciseById('push_machine_chest_press');
        const e2 = isHome ? this.getExerciseById('push_dumbbell_incline_press') : this.getExerciseById('push_incline_cable_fly');
        const e3 = isHome ? this.getExerciseById('push_lateral_raises') : this.getExerciseById('push_cable_lateral_raise');
        const e4 = isHome ? this.getExerciseById('push_bench_dips') : this.getExerciseById('push_tricep_rope_pushdown');
        [e1, e2, e3, e4].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      } else if (difficultyLevel === 'hard') {
        // Hard Level 3: Heavy Barbell & Dumbbell Compounds + Full Hypertrophy Volume
        const e1 = isHome ? this.getExerciseById('push_dumbbell_incline_press') : this.getExerciseById('push_barbell_bench_press');
        const e2 = this.getExerciseById('push_dumbbell_incline_press');
        const e3 = isHome ? this.getExerciseById('push_seated_dumbbell_shoulder_press') : this.getExerciseById('push_overhead_barbell_press');
        const e4 = this.getExerciseById('push_cable_chest_fly') || this.getExerciseById('push_pushups');
        const e5 = this.getExerciseById('push_lateral_raises');
        const e6 = this.getExerciseById('push_skull_crushers');
        const e7 = this.getExerciseById('push_tricep_rope_pushdown');
        [e1, e2, e3, e4, e5, e6, e7].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      } else {
        // Standard Level 2: Balanced Dumbbells + Cables (Supported Shoulder & Spine Posture)
        const e1 = this.getExerciseById('push_dumbbell_incline_press');
        const e2 = isHome ? this.getExerciseById('push_pushups') : this.getExerciseById('push_cable_chest_fly');
        const e3 = this.getExerciseById('push_seated_dumbbell_shoulder_press');
        const e4 = this.getExerciseById('push_lateral_raises');
        const e5 = this.getExerciseById('push_bench_dips') || this.getExerciseById('push_tricep_rope_pushdown');
        [e1, e2, e3, e4, e5].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      }
    } else if (splitId === 'pull') {
      if (difficultyLevel === 'easy') {
        // Easy Level 1: 100% Lower-Back Unloaded & Rotator-Cuff Supporting Cables/Machines
        const e1 = isHome ? this.getExerciseById('pull_single_arm_dumbbell_row') : this.getExerciseById('pull_straight_arm_pulldown');
        const e2 = this.getExerciseById('pull_seated_cable_row') || this.getExerciseById('pull_single_arm_dumbbell_row');
        const e3 = this.getExerciseById('pull_reverse_pec_deck') || this.getExerciseById('pull_face_pulls');
        const e4 = isHome ? this.getExerciseById('pull_hammer_curls') : this.getExerciseById('pull_cable_bicep_curl');
        [e1, e2, e3, e4].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      } else if (difficultyLevel === 'hard') {
        // Hard Level 3: Heavy Barbell Rows, Wide Pull-Ups, Chest-Supported Rows, Bicep Peak
        const e1 = this.getExerciseById('pull_barbell_bent_row');
        const e2 = this.getExerciseById('pull_pullups') || this.getExerciseById('pull_lat_pulldown');
        const e3 = this.getExerciseById('pull_single_arm_dumbbell_row');
        const e4 = this.getExerciseById('pull_seated_cable_row');
        const e5 = this.getExerciseById('pull_face_pulls');
        const e6 = this.getExerciseById('pull_incline_dumbbell_curl');
        const e7 = this.getExerciseById('pull_hammer_curls');
        [e1, e2, e3, e4, e5, e6, e7].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      } else {
        // Standard Level 2: Lat Pulldown + Chest-Supported Dumbbell Row + Face Pulls + Dumbbell Curls
        const e1 = this.getExerciseById('pull_lat_pulldown');
        const e2 = this.getExerciseById('pull_single_arm_dumbbell_row');
        const e3 = this.getExerciseById('pull_face_pulls');
        const e4 = this.getExerciseById('pull_incline_dumbbell_curl');
        const e5 = this.getExerciseById('pull_hammer_curls');
        [e1, e2, e3, e4, e5].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      }
    } else if (splitId === 'legs') {
      if (difficultyLevel === 'easy') {
        // Easy Level 1: Zero Lumbar Compression (Goblet Squat, Supported Glute Bridge, Seated Machines)
        const e1 = this.getExerciseById('legs_dumbbell_goblet_squat');
        const e2 = this.getExerciseById('legs_glute_bridge');
        const e3 = this.getExerciseById('legs_leg_extension');
        const e4 = this.getExerciseById('legs_leg_curl');
        [e1, e2, e3, e4].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      } else if (difficultyLevel === 'hard') {
        // Hard Level 3: Heavy Barbell Squat, Romanian Deadlift, Leg Press, Bulgarian Split Squat, Curls, Calves
        const e1 = isHome ? this.getExerciseById('legs_bulgarian_split_squat') : this.getExerciseById('legs_barbell_squat');
        const e2 = this.getExerciseById('legs_romanian_deadlift');
        const e3 = this.getExerciseById('legs_leg_press');
        const e4 = this.getExerciseById('legs_bulgarian_split_squat');
        const e5 = this.getExerciseById('legs_leg_curl');
        const e6 = this.getExerciseById('legs_standing_calf_raise');
        [e1, e2, e3, e4, e5, e6].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      } else {
        // Standard Level 2: Knee & Lower-Back Safe Sequence (Back-Supported Leg Press + Leg Curl + Controlled Goblet + Calf)
        const e1 = isHome ? this.getExerciseById('legs_dumbbell_goblet_squat') : this.getExerciseById('legs_leg_press');
        const e2 = this.getExerciseById('legs_leg_curl');
        const e3 = this.getExerciseById('legs_dumbbell_goblet_squat');
        const e4 = this.getExerciseById('legs_leg_extension');
        const e5 = this.getExerciseById('legs_standing_calf_raise');
        [e1, e2, e3, e4, e5].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      }
    } else if (splitId === 'shoulders_arms') {
      if (difficultyLevel === 'easy') {
        // Easy: Pure Cable & Supported Deltoid/Arm Isolation (Zero overhead impingement)
        const e1 = this.getExerciseById('push_cable_lateral_raise');
        const e2 = this.getExerciseById('pull_reverse_pec_deck');
        const e3 = this.getExerciseById('push_tricep_rope_pushdown');
        const e4 = this.getExerciseById('pull_cable_bicep_curl');
        [e1, e2, e3, e4].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      } else if (difficultyLevel === 'hard') {
        const e1 = this.getExerciseById('push_overhead_barbell_press');
        const e2 = this.getExerciseById('push_seated_dumbbell_shoulder_press');
        const e3 = this.getExerciseById('push_lateral_raises');
        const e4 = this.getExerciseById('pull_face_pulls');
        const e5 = this.getExerciseById('push_skull_crushers');
        const e6 = this.getExerciseById('pull_incline_dumbbell_curl');
        const e7 = this.getExerciseById('pull_hammer_curls');
        [e1, e2, e3, e4, e5, e6, e7].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      } else {
        const e1 = this.getExerciseById('push_seated_dumbbell_shoulder_press');
        const e2 = this.getExerciseById('push_lateral_raises');
        const e3 = this.getExerciseById('pull_face_pulls');
        const e4 = this.getExerciseById('pull_incline_dumbbell_curl');
        const e5 = this.getExerciseById('push_bench_dips');
        [e1, e2, e3, e4, e5].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      }
    } else if (splitId === 'upper') {
      if (difficultyLevel === 'easy') {
        const e1 = this.getExerciseById('push_machine_chest_press');
        const e2 = this.getExerciseById('pull_straight_arm_pulldown');
        const e3 = this.getExerciseById('pull_seated_cable_row');
        const e4 = this.getExerciseById('push_cable_lateral_raise');
        const e5 = this.getExerciseById('pull_cable_bicep_curl');
        [e1, e2, e3, e4, e5].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      } else if (difficultyLevel === 'hard') {
        const e1 = this.getExerciseById('push_barbell_bench_press');
        const e2 = this.getExerciseById('pull_barbell_bent_row');
        const e3 = this.getExerciseById('push_dumbbell_incline_press');
        const e4 = this.getExerciseById('pull_pullups');
        const e5 = this.getExerciseById('push_overhead_barbell_press');
        const e6 = this.getExerciseById('push_skull_crushers');
        const e7 = this.getExerciseById('pull_incline_dumbbell_curl');
        [e1, e2, e3, e4, e5, e6, e7].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      } else {
        const e1 = this.getExerciseById('push_dumbbell_incline_press');
        const e2 = this.getExerciseById('pull_lat_pulldown');
        const e3 = this.getExerciseById('pull_single_arm_dumbbell_row');
        const e4 = this.getExerciseById('push_seated_dumbbell_shoulder_press');
        const e5 = this.getExerciseById('pull_incline_dumbbell_curl');
        const e6 = this.getExerciseById('push_tricep_rope_pushdown');
        [e1, e2, e3, e4, e5, e6].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      }
    } else if (splitId === 'lower') {
      if (difficultyLevel === 'easy') {
        const e1 = this.getExerciseById('legs_dumbbell_goblet_squat');
        const e2 = this.getExerciseById('legs_glute_bridge');
        const e3 = this.getExerciseById('legs_leg_extension');
        const e4 = this.getExerciseById('legs_leg_curl');
        [e1, e2, e3, e4].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      } else if (difficultyLevel === 'hard') {
        const e1 = isHome ? this.getExerciseById('legs_bulgarian_split_squat') : this.getExerciseById('legs_barbell_squat');
        const e2 = this.getExerciseById('legs_romanian_deadlift');
        const e3 = this.getExerciseById('legs_leg_press');
        const e4 = this.getExerciseById('legs_bulgarian_split_squat');
        const e5 = this.getExerciseById('legs_leg_curl');
        const e6 = this.getExerciseById('legs_standing_calf_raise');
        [e1, e2, e3, e4, e5, e6].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      } else {
        const e1 = this.getExerciseById('legs_leg_press');
        const e2 = this.getExerciseById('legs_glute_bridge');
        const e3 = this.getExerciseById('legs_leg_curl');
        const e4 = this.getExerciseById('legs_leg_extension');
        const e5 = this.getExerciseById('legs_standing_calf_raise');
        [e1, e2, e3, e4, e5].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      }
    } else if (splitId === 'full_body') {
      if (difficultyLevel === 'easy') {
        const e1 = this.getExerciseById('push_machine_chest_press');
        const e2 = this.getExerciseById('pull_seated_cable_row');
        const e3 = this.getExerciseById('legs_dumbbell_goblet_squat');
        const e4 = this.getExerciseById('push_cable_lateral_raise');
        const e5 = this.getExerciseById('core_dead_bug');
        [e1, e2, e3, e4, e5].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      } else if (difficultyLevel === 'hard') {
        const e1 = this.getExerciseById('push_barbell_bench_press');
        const e2 = this.getExerciseById('pull_barbell_bent_row');
        const e3 = this.getExerciseById('legs_barbell_squat');
        const e4 = this.getExerciseById('legs_romanian_deadlift');
        const e5 = this.getExerciseById('push_overhead_barbell_press');
        const e6 = this.getExerciseById('core_cable_crunch');
        [e1, e2, e3, e4, e5, e6].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      } else {
        const e1 = this.getExerciseById('push_dumbbell_incline_press');
        const e2 = this.getExerciseById('pull_lat_pulldown');
        const e3 = this.getExerciseById('legs_leg_press');
        const e4 = this.getExerciseById('push_lateral_raises');
        const e5 = this.getExerciseById('core_pallof_press');
        [e1, e2, e3, e4, e5].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
      }
    } else {
      // Active recovery / core
      const e1 = this.getExerciseById('core_plank_hold');
      const e2 = this.getExerciseById('core_dead_bug');
      const e3 = this.getExerciseById('core_bird_dog');
      const e4 = this.getExerciseById('core_side_plank');
      const e5 = this.getExerciseById('recovery_full_body_stretch');
      [e1, e2, e3, e4, e5].forEach(e => { if (e && !rawExercises.some(r => r.id === e.id)) rawExercises.push(e); });
    }

    // Filter by equipment
    let filteredExercises = rawExercises.filter(matchesEquipment);

    // If equipment filter trimmed too much, backfill with compatible substitutes
    if (filteredExercises.length < 3) {
      const backfills = exerciseSeedData.filter(e => {
        const catMatch = splitId === 'push' ? e.category === 'push' :
                         splitId === 'pull' ? e.category === 'pull' :
                         splitId === 'legs' ? e.category === 'legs' : true;
        return catMatch && matchesEquipment(e) && !filteredExercises.some(f => f.id === e.id);
      });
      filteredExercises = [...filteredExercises, ...backfills.slice(0, 5 - filteredExercises.length)];
    }

    // Apply Time Constraints
    let finalExercisesToInclude = filteredExercises;
    if (timeConstraint === '10min') {
      // 10 mins: Top 2 high-yield compound movements
      finalExercisesToInclude = filteredExercises.slice(0, 2);
    } else if (timeConstraint === '20min') {
      // 20 mins: 3 key movements
      finalExercisesToInclude = filteredExercises.slice(0, 3);
    } else if (timeConstraint === '30min') {
      // 30 mins: 4 key movements
      finalExercisesToInclude = filteredExercises.slice(0, 4);
    }

    if (finalExercisesToInclude.length === 0) {
      finalExercisesToInclude = exerciseSeedData.slice(0, 3);
    }

    // Build WorkoutExercise array with progression-advised weights and calibrated sets
    const workoutExercises: WorkoutExercise[] = finalExercisesToInclude.map((ex, idx) => {
      const advice = this.calculateProgression(ex.id, history);

      // Calibrate sets based on difficulty level, time constraint, return status, and daily readiness
      let baseSets = ex.targetSets || 3;
      if (difficultyLevel === 'easy' || isAdaptiveReturn) {
        baseSets = 2; // Easy Level 1: 2 controlled joint-safe sets per exercise
      } else if (difficultyLevel === 'hard') {
        baseSets = idx <= 1 ? 5 : 4; // Advanced Level 3: 4-5 sets per exercise
      } else {
        baseSets = Math.max(3, Math.min(4, baseSets)); // Standard Level 2: 3-4 sets
      }

      if (hasLowReadiness && baseSets > 2) {
        baseSets = Math.max(2, baseSets - 1);
      }

      if (timeConstraint === '10min') baseSets = 2;
      else if (timeConstraint === '20min') baseSets = Math.min(baseSets, 3);

      // Calibrate rep range and target RPE
      let targetRepRange = ex.targetRepRange || '8-10';
      let targetRpe = ex.rpeTarget || 8;
      let restSeconds = ex.restSeconds || 90;

      if (difficultyLevel === 'easy' || isAdaptiveReturn) {
        targetRepRange = '12-15';
        targetRpe = 6.5;
        restSeconds = 60;
      } else if (difficultyLevel === 'hard') {
        if (idx <= 1) {
          targetRepRange = '6-8';
          targetRpe = 9;
          restSeconds = 120;
        } else {
          targetRepRange = '8-10';
          targetRpe = 8.5;
          restSeconds = 105;
        }
      } else {
        targetRepRange = '8-12';
        targetRpe = 8.0;
        restSeconds = 90;
      }

      // Auto-Regulate based on Daily Readiness
      if (hasLowReadiness) {
        targetRpe = Math.max(6.0, targetRpe - 1.5);
        restSeconds = restSeconds + 30; // Extra recovery buffer between sets
      } else if (hasOptimalReadiness) {
        targetRpe = Math.min(9.5, targetRpe + 0.5);
      }

      const sets: SetLog[] = [];
      for (let i = 1; i <= baseSets; i++) {
        // Use per-set RPE-calibrated weight suggestion from previous session if available
        const setRpeAdvice =
          advice.setBySetSuggestions?.[i - 1] ||
          (advice.setBySetSuggestions && advice.setBySetSuggestions.length > 0
            ? advice.setBySetSuggestions[advice.setBySetSuggestions.length - 1]
            : undefined);

        let recWeight = setRpeAdvice ? setRpeAdvice.suggestedWeight : advice.recommendedWeight;
        if (isAdaptiveReturn) {
          recWeight = Math.max(0, Math.round((recWeight * 0.85) / 2.5) * 2.5); // 15% deload on return
        } else if (difficultyLevel === 'easy') {
          recWeight = Math.max(0, Math.round((recWeight * 0.85) / 2.5) * 2.5); // 15% lighter for joint/shoulder/back safety
        } else if (difficultyLevel === 'hard' && recWeight > 0) {
          const boosted = Math.round((recWeight * 1.075) / 2.5) * 2.5;
          recWeight = boosted > recWeight ? boosted : recWeight + 2.5; // +5-7.5% overload on Advanced
        }

        if (hasLowReadiness && difficultyLevel !== 'easy') {
          recWeight = Math.max(0, Math.round((recWeight * 0.90) / 2.5) * 2.5); // 10% auto-regulation deload
        }

        sets.push({
          id: `set_${ex.id}_${i}`,
          setNumber: i,
          targetReps: targetRepRange,
          actualReps: parseInt(targetRepRange.split('-')[0] || '8', 10),
          targetWeight: recWeight,
          actualWeight: recWeight,
          rpe: targetRpe,
          completed: false,
        });
      }

      return {
        exerciseId: ex.id,
        exerciseName: ex.name,
        exerciseNameAr: ex.nameAr,
        primaryMuscle: ex.primaryMuscle,
        sets,
        restSeconds,
        targetRpe,
        completed: false,
      };
    });

    // Determine estimated duration
    let estimatedDuration = 50;
    if (timeConstraint === '10min') estimatedDuration = 12;
    else if (timeConstraint === '20min') estimatedDuration = 22;
    else if (timeConstraint === '30min') estimatedDuration = 32;
    else if (difficultyLevel === 'easy') estimatedDuration = 35;
    else if (difficultyLevel === 'hard') estimatedDuration = 65;

    return {
      id: 'session_' + Date.now(),
      date: today,
      name: finalSessionName,
      nameAr: finalSessionNameAr,
      type: currentMeta.type,
      splitId,
      mode: profile.mode,
      durationMinutes: estimatedDuration,
      exercises: workoutExercises,
      completed: false,
      startedAt: Date.now(),
      difficultyLevel,
      timeConstraint,
      equipmentFocus: equipment,
      isAdaptiveReturn,
      dailyReadiness: effectiveReadiness || undefined,
      primaryMusclesTrained: Array.from(new Set(workoutExercises.map(e => e.primaryMuscle))),
      isSubstituted: Boolean(substitutionDetails),
      originalType: substitutionDetails?.originalType,
      originalName: substitutionDetails?.originalName,
      originalNameAr: substitutionDetails?.originalNameAr,
      substitutionReason: substitutionDetails?.reason,
    };
  },

  // Get list of all available workout splits for substitution
  getAvailableSplits() {
    return [
      {
        id: 'push',
        name: 'Push (Chest, Shoulders & Triceps)',
        nameAr: 'دفع (الصدر، الأكتاف، الترايسبس)',
        description: 'Focus on horizontal and vertical pressing power and upper body anterior chain.',
        descriptionAr: 'تركيز على القوة الدافعة الأفقية والرأسية وعضلات الصدر والأكتاف والترايسبس.',
        targetCategory: 'push',
        icon: 'Flame',
        color: 'from-amber-500/20 to-orange-500/10 border-amber-500/30 text-amber-400',
        muscles: ['Chest', 'Shoulders', 'Triceps'],
        musclesAr: ['الصدر', 'الأكتاف', 'الترايسبس'],
      },
      {
        id: 'pull',
        name: 'Pull (Back, Lats, Rear Delts & Biceps)',
        nameAr: 'سحب (عضلات الظهر، اللاتس، الكتف الخلفي، البايسبس)',
        description: 'Target back width, vertical pulldowns, heavy rows and arm flexion.',
        descriptionAr: 'بناء كثافة وسعة عضلات الظهر، السحب العالي والتجديف وقوة الذراعين.',
        targetCategory: 'pull',
        icon: 'Zap',
        color: 'from-blue-500/20 to-cyan-500/10 border-blue-500/30 text-blue-400',
        muscles: ['Back', 'Lats', 'Biceps', 'Rear Delts'],
        musclesAr: ['الظهر', 'اللاتس', 'البايسبس', 'الكتف الخلفي'],
      },
      {
        id: 'legs',
        name: 'Legs & Calves (Quads, Hamstrings, Calves)',
        nameAr: 'أرجل وسمانة (الفخذ الأمامي، الفخذ الخلفي، السمانة)',
        description: 'Lower body foundation, quadriceps loading, posterior chain hinges and calf drives.',
        descriptionAr: 'قوة الجزء السفلي، تقوية أوتار الركبة والأفخاذ الأمامية والسمانة.',
        targetCategory: 'legs',
        icon: 'Target',
        color: 'from-emerald-500/20 to-teal-500/10 border-emerald-500/30 text-emerald-400',
        muscles: ['Quads', 'Hamstrings', 'Glutes', 'Calves'],
        musclesAr: ['الفخذ الأمامي', 'الفخذ الخلفي', 'المؤخرة', 'السمانة'],
      },
      {
        id: 'shoulders_arms',
        name: 'Shoulders & Arms Hypertrophy Focus',
        nameAr: 'تركيز الأكتاف والذراعين (بايسبس، ترايسبس، رفرفة)',
        description: 'Dedicated shoulder capping and arm isolation when legs or back need recovery.',
        descriptionAr: 'تركيز عالي على استهداف الأكتاف والباي والتراي عند الشعور بإجهاد في الأرجل أو الظهر.',
        targetCategory: 'push',
        icon: 'Sparkles',
        color: 'from-purple-500/20 to-indigo-500/10 border-purple-500/30 text-purple-400',
        muscles: ['Shoulders', 'Biceps', 'Triceps', 'Forearms'],
        musclesAr: ['الأكتاف', 'البايسبس', 'الترايسبس', 'الساعد'],
      },
      {
        id: 'upper',
        name: 'Upper Body Power & Mass (Chest & Back)',
        nameAr: 'جزء علوي شامل (توازن الصدر والظهر والذراعين)',
        description: 'Complete upper body stimulation combining antagonist chest and back movements.',
        descriptionAr: 'تحفيز شامل لكامل الجزء العلوي بدمج تمارين الصدر والظهر المتقابلة.',
        targetCategory: 'push',
        icon: 'ShieldCheck',
        color: 'from-sky-500/20 to-blue-500/10 border-sky-500/30 text-sky-400',
        muscles: ['Chest', 'Back', 'Shoulders', 'Arms'],
        musclesAr: ['الصدر', 'الظهر', 'الأكتاف', 'الذراعين'],
      },
      {
        id: 'lower',
        name: 'Lower Body & Glutes (Hinges & Posterior)',
        nameAr: 'جزء سفلي وتركيز السلسلة الخلفية والأفخاذ',
        description: 'Glute bridges, leg curls, lunges, and calf work with lower spinal load.',
        descriptionAr: 'ديدليفت روماني، طعنات، ومرجحة أرجل مع تقليل الضغط على أسفل الظهر.',
        targetCategory: 'legs',
        icon: 'Scale',
        color: 'from-lime-500/20 to-emerald-500/10 border-lime-500/30 text-lime-400',
        muscles: ['Hamstrings', 'Glutes', 'Quads', 'Calves'],
        musclesAr: ['الفخذ الخلفي', 'المؤخرة', 'الفخذ الأمامي', 'السمانة'],
      },
      {
        id: 'full_body',
        name: 'Full Body Functional & Dumbbells',
        nameAr: 'تدريب شامل للجسم بالدمبل ووزن الجسم (منزلي/سريع)',
        description: 'Full kinetic chain activation with pushups, rows, squats, and core circuits.',
        descriptionAr: 'تفعيل شامل لجميع المجموعات العضلية بتمارين مركبة بوزن الجسم والدمبل.',
        targetCategory: 'full_body',
        icon: 'Activity',
        color: 'from-rose-500/20 to-orange-500/10 border-rose-500/30 text-rose-400',
        muscles: ['Full Body', 'Core', 'Cardio'],
        musclesAr: ['كامل الجسم', 'الكور', 'اللياقة'],
      },
      {
        id: 'rest_active',
        name: 'Core Stability & Active Recovery Mobility',
        nameAr: 'استشفاء نشط، كور ومرونة المفاصل',
        description: 'Gentle core bracing, thoracic mobility, deep stretching, and blood flow enhancement.',
        descriptionAr: 'تقوية عضلات البطن العميقة والكور، إطالات شاملة وتنشيط الدورة الدموية.',
        targetCategory: 'core',
        icon: 'Moon',
        color: 'from-indigo-500/20 to-violet-500/10 border-indigo-500/30 text-indigo-400',
        muscles: ['Core', 'Abs', 'Mobility', 'Flexibility'],
        musclesAr: ['الكور', 'عضلات البطن', 'المرونة', 'المفاصل'],
      },
      {
        id: 'cardio_conditioning',
        name: 'Low-Impact Zone 2 Cardio (Bike & Walk)',
        nameAr: 'كارديو منخفض الصدمات (دراجة ثابتة ومشي)',
        description: 'Joint-friendly stationary bike and treadmill walking for steady fat loss.',
        descriptionAr: 'دراجة ثابتة ومشي على السير لحرق الدهون بأمان للمفاصل والركبة.',
        targetCategory: 'cardio',
        icon: 'Gauge',
        color: 'from-pink-500/20 to-red-500/10 border-pink-500/30 text-pink-400',
        muscles: ['Heart', 'Cardio', 'Endurance'],
        musclesAr: ['صحة القلب', 'التحمل', 'حرق السعرات'],
      }
    ];
  },

  // Build a specific workout for any chosen split or substitution
  buildWorkoutForSplit(
    splitId: string,
    profile: UserProfile,
    history: WorkoutSession[],
    substitutionDetails?: {
      originalType?: string;
      originalName?: string;
      originalNameAr?: string;
      reason?: string;
      reasonAr?: string;
    } | any
  ): WorkoutSession {
    const isOptionsObject = substitutionDetails && typeof substitutionDetails === 'object' && ('difficultyLevel' in substitutionDetails || 'timeConstraint' in substitutionDetails || 'equipment' in substitutionDetails);

    if (isOptionsObject) {
      return this.buildAdaptiveWorkout({
        profile,
        history,
        splitId,
        ...substitutionDetails,
      });
    }

    return this.buildAdaptiveWorkout({
      profile,
      history,
      splitId,
      substitutionDetails,
    });
  },

  // Evaluate Muscle Recovery Status across recent sessions
  getMuscleRecoveryStatus(history: WorkoutSession[]): MuscleRecoveryState[] {
    const muscleGroups: { key: string; name: string; nameAr: string; keywords: string[] }[] = [
      { key: 'chest', name: 'Chest (Pectorals)', nameAr: 'عضلات الصدر', keywords: ['chest', 'pectorals', 'bench', 'pushup'] },
      { key: 'back', name: 'Back (Lats & Traps)', nameAr: 'عضلات الظهر واللاتس', keywords: ['back', 'lats', 'traps', 'row', 'pulldown'] },
      { key: 'quads', name: 'Quadriceps (Front Thighs)', nameAr: 'الفخذ الأمامي (الكوادس)', keywords: ['quads', 'quadriceps', 'squat', 'leg press'] },
      { key: 'hamstrings', name: 'Hamstrings & Glutes', nameAr: 'الفخذ الخلفي والمؤخرة', keywords: ['hamstring', 'glute', 'rdl', 'deadlift'] },
      { key: 'shoulders', name: 'Shoulders (Deltoids)', nameAr: 'الأكتاف (الدالية)', keywords: ['shoulder', 'deltoid', 'press', 'lateral'] },
      { key: 'arms', name: 'Arms (Biceps & Triceps)', nameAr: 'الذراعين (باي وتراي)', keywords: ['bicep', 'tricep', 'arm', 'curl'] },
      { key: 'core', name: 'Core & Abs', nameAr: 'عضلات البطن والكور', keywords: ['core', 'abs', 'plank', 'abdominal'] },
    ];

    const completed = history.filter(h => h.completed);
    const nowMs = Date.now();

    return muscleGroups.map(mg => {
      let hoursSinceLastTrained = 999;
      let volumeLast72hKg = 0;

      for (const session of completed) {
        const sessionTime = session.completedAt || session.startedAt || new Date(session.date).getTime();
        const diffHours = (nowMs - sessionTime) / (1000 * 60 * 60);

        if (diffHours < 72) {
          // Check if session exercises hit this muscle
          let sessionHitMuscle = false;
          session.exercises.forEach(ex => {
            const match = mg.keywords.some(k => 
              ex.primaryMuscle?.toLowerCase().includes(k) || 
              ex.exerciseName?.toLowerCase().includes(k)
            );
            if (match) {
              sessionHitMuscle = true;
              ex.sets.forEach(s => {
                if (s.completed) {
                  volumeLast72hKg += (s.actualWeight || 0) * (s.actualReps || 0);
                }
              });
            }
          });

          if (sessionHitMuscle && diffHours < hoursSinceLastTrained) {
            hoursSinceLastTrained = Math.round(diffHours);
          }
        }
      }

      let status: 'fresh' | 'recovering' | 'fatigued' = 'fresh';
      let recoveryScorePercent = 100;
      let recommendedToTrain = true;
      let advice = 'Muscle fully recovered and primed for progressive overload.';
      let adviceAr = 'العضلة مستشفية بالكامل وجاهزة للتدريب والحمل المتدرج.';

      if (hoursSinceLastTrained < 24) {
        status = 'fatigued';
        recoveryScorePercent = Math.min(45, Math.round((hoursSinceLastTrained / 24) * 45));
        recommendedToTrain = false;
        advice = `Trained recently (${hoursSinceLastTrained}h ago). Prioritize recovery or other muscle groups.`;
        adviceAr = `تم تدريبها مؤخراً (منذ ${hoursSinceLastTrained} ساعة). يُفضل التركيز على عضلات أخرى لدعم الاستشفاء.`;
      } else if (hoursSinceLastTrained < 48) {
        status = 'recovering';
        recoveryScorePercent = Math.min(85, Math.round(45 + ((hoursSinceLastTrained - 24) / 24) * 40));
        recommendedToTrain = true;
        advice = `Active recovery state (${hoursSinceLastTrained}h ago). Can train with standard or moderate intensity.`;
        adviceAr = `في مرحلة استشفاء نشط (منذ ${hoursSinceLastTrained} ساعة). يمكن تدريبها بشدة قياسية أو خفيفة.`;
      }

      return {
        muscleKey: mg.key,
        name: mg.name,
        nameAr: mg.nameAr,
        status,
        recoveryScorePercent,
        hoursSinceLastTrained: hoursSinceLastTrained === 999 ? -1 : hoursSinceLastTrained,
        volumeLast72hKg,
        recommendedToTrain,
        advice,
        adviceAr,
      };
    });
  },

  // Check if user missed an earlier scheduled workout and suggest catch-up / adaptive restart
  getMissedWorkoutInfo(history: WorkoutSession[], profile: UserProfile): { 
    hasMissedWorkout: boolean; 
    missedSplit?: any; 
    daysInactive: number; 
    message: string; 
    messageAr: string; 
  } {
    const completed = history.filter(h => h.completed);
    if (completed.length === 0) {
      return {
        hasMissedWorkout: false,
        daysInactive: 0,
        message: 'Welcome to your training journey! Ready for Day 1.',
        messageAr: 'أهلاً بك في رحلتك التدريبية! جاهز للبدء في اليوم الأول.',
      };
    }

    const lastWorkout = completed[0];
    const lastDate = parseDateAtMidnight(lastWorkout.date);
    const today = parseDateAtMidnight(new Date().toISOString().split('T')[0]);
    const daysInactive = Math.round((today.getTime() - lastDate.getTime()) / (1000 * 60 * 60 * 24));

    if (daysInactive >= 4) {
      return {
        hasMissedWorkout: true,
        daysInactive,
        message: `Welcome back! You took a ${daysInactive}-day break. We prepared an adaptive ramp-up session to ease you back in smoothly without excessive soreness.`,
        messageAr: `مرحباً بعودتك! انقطعت لمدة ${daysInactive} أيام. قمنا بإعداد تمرين تدريجي ذكي لتنشيط العضلات بسلاسة بدون إجهاد مفرط.`,
      };
    }

    if (daysInactive >= 2 && lastWorkout.type === 'push') {
      const splits = this.getAvailableSplits();
      const pullSplit = splits.find(s => s.id === 'pull') || splits[1];
      return {
        hasMissedWorkout: true,
        missedSplit: pullSplit,
        daysInactive,
        message: `Previous completed workout was Push. You can resume with Pull Day or customize today's workout.`,
        messageAr: `آخر تمرين مكتمل كان تمرينة الدفع. يمكنك إكمال الجدول بتمرينة السحب أو اختيار أي تمرين يناسبك.`,
      };
    }

    return {
      hasMissedWorkout: false,
      daysInactive,
      message: 'On track with your progressive schedule.',
      messageAr: 'أنت ملتزم بجدولك التدريبي المتدرج.',
    };
  },

  // Build an adaptive "Welcome Back" session after long inactivity
  buildWelcomeBackWorkout(profile: UserProfile, history: WorkoutSession[], daysInactive: number): WorkoutSession {
    const splitId = daysInactive > 7 ? 'full_body' : this.getTodayPPLPhase(history, profile);
    return this.buildAdaptiveWorkout({
      profile,
      history,
      splitId,
      difficultyLevel: 'easy',
      isAdaptiveReturn: true,
      inactivityDays: daysInactive,
      customName: `Adaptive Return: ${splitId.toUpperCase()} Ramp-Up`,
      customNameAr: `عودة تدريجية ذكية: تنشيط (${splitId})`,
    });
  },

  // Smart Ranked Substitutes: Matches muscle, pattern, equipment, difficulty
  getSmartRankedSubstitutes(
    exerciseId: string,
    options?: {
      equipment?: WorkoutEquipmentFilter;
      difficulty?: WorkoutDifficultyLevel;
      lowFatigueOnly?: boolean;
      filterMuscle?: string;
      location?: string;
    }
  ): SmartSubstituteItem[] {
    const current = this.getExerciseById(exerciseId);
    if (!current) return [];

    const candidates = exerciseSeedData.filter(e => e.id !== exerciseId);
    const directAltIds = new Set(current.alternatives || []);

    const matchesEquipmentFilter = (candEqRaw: string, eqFilter?: WorkoutEquipmentFilter): boolean => {
      if (!eqFilter || eqFilter === 'all' || eqFilter === 'gym') return true;
      const candEq = candEqRaw.toLowerCase();
      if (eqFilter === 'home') {
        return candEq.includes('dumbbell') || candEq.includes('bodyweight') || candEq.includes('band');
      }
      if (eqFilter === 'dumbbells') {
        return candEq.includes('dumbbell');
      }
      if (eqFilter === 'barbell') {
        return candEq.includes('barbell') || candEq.includes('ez-bar') || candEq.includes('ez bar');
      }
      if (eqFilter === 'bodyweight') {
        return candEq.includes('bodyweight') || candEq.includes('pull-up') || candEq.includes('dip') || candEq.includes('floor');
      }
      if (eqFilter === 'cables') {
        return candEq.includes('cable') || candEq.includes('pulldown');
      }
      if (eqFilter === 'machines') {
        return candEq.includes('machine') || candEq.includes('smith') || candEq.includes('leg press') || candEq.includes('pec deck');
      }
      return true;
    };

    const scored: SmartSubstituteItem[] = candidates.map(cand => {
      let score = 0;
      const reasons: string[] = [];
      const reasonsAr: string[] = [];

      // 1. Direct programmed alternative bonus (+15 pts)
      if (directAltIds.has(cand.id)) {
        score += 15;
        reasons.push('Direct programmed variation');
        reasonsAr.push('بديل مكافئ مباشر');
      }

      // 2. Target Primary Muscle Match (+45 pts) or Sub-region / Category Match
      const curMuscle = current.primaryMuscle.toLowerCase().trim();
      const candMuscle = cand.primaryMuscle.toLowerCase().trim();
      const samePrimaryMuscle = candMuscle === curMuscle;
      const sameRootMuscle = candMuscle.split(' ')[0] === curMuscle.split(' ')[0] ||
        cand.secondaryMuscles.some(m => m.toLowerCase().includes(curMuscle.split(' ')[0]));
      const sameCategory = cand.category === current.category;

      if (samePrimaryMuscle) {
        score += 45;
        reasons.push('Exact muscle match');
        reasonsAr.push('نفس العضلة المستهدفة بدقة');
      } else if (sameRootMuscle) {
        score += 35;
        reasons.push('Targets same muscle group');
        reasonsAr.push('يستهدف نفس المجموعة العضلية');
      } else if (sameCategory) {
        score += 20;
        reasons.push('Same kinetic chain');
        reasonsAr.push('نفس السلسلة الحركية');
      }

      // 3. Movement Pattern Match (+25 pts)
      if (cand.movementPattern && current.movementPattern && cand.movementPattern === current.movementPattern) {
        score += 25;
        reasons.push('Identical biomechanics');
        reasonsAr.push('نفس المسار الميكانيكي الحيوي');
      } else if (cand.exerciseType === current.exerciseType) {
        score += 10;
      }

      // 4. Equipment Filter (+20 pts) & Different Equipment Bonus for Congestion
      const candEq = cand.equipment.toLowerCase();
      const curEq = current.equipment.toLowerCase();
      const equipmentMatch = matchesEquipmentFilter(cand.equipment, options?.equipment);
      if (equipmentMatch) {
        score += 20;
      }
      if (candEq !== curEq) {
        reasons.push(`Uses ${cand.equipment}`);
        reasonsAr.push(`يستخدم ${cand.equipmentAr || cand.equipment}`);
      }

      // 5. Low Fatigue Filter Preference
      const isLowerFatigue = !candEq.includes('barbell') || cand.exerciseType === 'isolation';
      if (options?.lowFatigueOnly && isLowerFatigue) {
        score += 15;
        reasons.push('Lower spinal & joint fatigue');
        reasonsAr.push('إجهاد أقل على المفاصل وأسفل الظهر');
      }

      const normalizedScore = Math.min(99, Math.max(65, score));

      return {
        exercise: cand,
        matchScore: normalizedScore,
        reason: reasons.join(' · ') || 'Equivalent biomechanical movement',
        reasonAr: reasonsAr.join(' · ') || 'بديل حركي متناسق لنفس العضلة',
        equipmentMatch,
        targetMuscleMatch: samePrimaryMuscle || sameRootMuscle || directAltIds.has(cand.id),
        isLowerFatigue,
      };
    });

    // Primary filter: matches target muscle (or direct alt) AND matches equipment filter
    let filtered = scored.filter(s => s.targetMuscleMatch && s.equipmentMatch);

    // Fallback if user selected a specific equipment filter (e.g., 'machines' or 'cables') and few exact muscle matches exist:
    // include same-category exercises that match the requested equipment
    if (filtered.length < 3 && options?.equipment && options.equipment !== 'all') {
      const categoryFallback = scored.filter(
        s => s.equipmentMatch && s.exercise.category === current.category && !filtered.includes(s)
      );
      filtered = [...filtered, ...categoryFallback];
    }

    // Apply explicit muscle filter if provided
    if (options?.filterMuscle && options.filterMuscle !== 'all') {
      const mFilter = options.filterMuscle.toLowerCase();
      filtered = filtered.filter(s => s.exercise.primaryMuscle.toLowerCase().includes(mFilter));
    }

    return filtered
      .sort((a, b) => b.matchScore - a.matchScore)
      .slice(0, 10);
  },

  // Smart substitutes with muscle, equipment, and fatigue filters (Legacy + Adaptive compatibility)
  getSmartSubstitutes(
    exerciseId: string,
    options?: {
      filterCategory?: string;
      filterMuscle?: string;
      filterEquipment?: string;
      lowFatigueOnly?: boolean;
    }
  ): Exercise[] {
    const ranked = this.getSmartRankedSubstitutes(exerciseId, {
      equipment: (options?.filterEquipment as any) || 'all',
      lowFatigueOnly: options?.lowFatigueOnly,
      filterMuscle: options?.filterMuscle,
    });

    if (ranked.length > 0) {
      return ranked.map(r => r.exercise);
    }

    const current = this.getExerciseById(exerciseId);
    if (!current) return exerciseSeedData.slice(0, 8);

    return exerciseSeedData.filter(e => {
      if (e.id === exerciseId) return false;
      const sameCat = e.category === current.category;
      const sameMuscle = e.primaryMuscle.toLowerCase().split(' ')[0] === current.primaryMuscle.toLowerCase().split(' ')[0];
      return sameCat || sameMuscle;
    }).slice(0, 8);
  },

  // Progressive Overload & RPE Auto-Regulation Intelligence Engine for Future Sessions
  calculateProgression(exerciseId: string, history: WorkoutSession[]): ProgressionAdvice {
    const exercise = this.getExerciseById(exerciseId);
    const isCompound = exercise?.exerciseType === 'compound';
    const defaultBaselineWeight = exercise?.category === 'legs' ? 60 : exercise?.category === 'push' ? 40 : 35;

    // Find previous sessions with this exercise (sorted newest first)
    const matchingSessions = (history || [])
      .filter(s => s.completed && s.exercises?.some(e => e.exerciseId === exerciseId))
      .sort((a, b) => {
        const tA = a.completedAt || a.startedAt || new Date(a.date).getTime();
        const tB = b.completedAt || b.startedAt || new Date(b.date).getTime();
        return tB - tA;
      });

    if (matchingSessions.length === 0) {
      return {
        recommendedWeight: defaultBaselineWeight,
        recommendedReps: exercise?.targetRepRange || '8-10',
        recommendedRpe: exercise?.rpeTarget || 8,
        reason: 'Initial calibrated baseline weight for technique mastery. Log RPE on each set to unlock dynamic next-session weight adjustments.',
        reasonAr: 'وزن ابتدائي لتأكيد التكنيك السليم. سجّل مؤشر الجهد (RPE) بجانب كل مجموعة ليقوم النظام باقتراح تعديلات الوزن تلقائياً في الجلسات القادمة.',
        status: 'baseline',
        weightDeltaKg: 0,
      };
    }

    const lastExData = matchingSessions[0].exercises.find(e => e.exerciseId === exerciseId)!;
    const completedSets = lastExData.sets.filter(s => s.completed);

    if (completedSets.length === 0) {
      const fallbackW = lastExData.sets[0]?.targetWeight || defaultBaselineWeight;
      return {
        recommendedWeight: fallbackW,
        recommendedReps: exercise?.targetRepRange || '8-10',
        recommendedRpe: 8,
        reason: 'Maintain previous session target weight.',
        reasonAr: 'الحفاظ على الوزن المستهدف من الجلسة السابقة.',
        status: 'maintain',
        lastWeight: fallbackW,
        weightDeltaKg: 0,
      };
    }

    const repParts = (exercise?.targetRepRange || '8-10').split('-').map(p => parseInt(p, 10));
    const minTargetReps = repParts[0] || 8;
    const maxTargetReps = repParts[1] || minTargetReps || 10;
    const targetRpe = exercise?.rpeTarget || 8;

    // Build per-set RPE-driven weight suggestions for the next session
    const setBySetSuggestions: SetRPEProgressionSuggestion[] = completedSets.map((s, idx) => {
      const w = typeof s.actualWeight === 'number' ? s.actualWeight : (s.targetWeight || defaultBaselineWeight);
      const r = typeof s.actualReps === 'number' ? s.actualReps : minTargetReps;
      const loggedRpe = typeof s.rpe === 'number' ? s.rpe : 8;

      const rpeCalc = RPECalculatorService.calculateSuggestion({
        currentWeight: w,
        actualReps: r,
        actualRpe: loggedRpe,
        targetRpe,
        targetReps: r,
        exerciseName: exercise?.name,
        isCompound,
      });

      let suggestedW = rpeCalc.suggestedWeight;
      let action: 'increase' | 'maintain' | 'decrease' = 'maintain';

      if (w > 0) {
        if (loggedRpe <= 7.0) {
          const jump = isCompound && w >= 40 ? 5 : 2.5;
          suggestedW = Math.round((w + jump) * 10) / 10;
          action = 'increase';
        } else if (loggedRpe <= 8.0 && r >= minTargetReps) {
          const jump = isCompound ? 2.5 : (w < 20 ? 1 : 2.5);
          suggestedW = Math.round((w + jump) * 10) / 10;
          action = 'increase';
        } else if (loggedRpe <= 8.5 && r >= maxTargetReps) {
          const jump = isCompound ? 2.5 : 1;
          suggestedW = Math.round((w + jump) * 10) / 10;
          action = 'increase';
        } else if (loggedRpe >= 9.5 || (loggedRpe >= 9.0 && r < minTargetReps)) {
          const drop = isCompound && w >= 40 ? 2.5 : (w >= 15 ? 2 : 1);
          suggestedW = Math.max(0, Math.round((w - drop) * 10) / 10);
          action = 'decrease';
        } else {
          suggestedW = w;
          action = 'maintain';
        }
      }

      const delta = Math.round((suggestedW - w) * 10) / 10;
      return {
        setNumber: idx + 1,
        lastWeight: w,
        lastReps: r,
        lastRpe: loggedRpe,
        suggestedWeight: suggestedW,
        weightDelta: delta,
        action,
        reasonEn:
          action === 'increase'
            ? `Set ${idx + 1} was logged at RPE ${loggedRpe} (${10 - loggedRpe} RIR) → +${delta} kg suggested`
            : action === 'decrease'
            ? `Set ${idx + 1} reached RPE ${loggedRpe} (near failure) → ${delta} kg deload suggested`
            : `Set ${idx + 1} at RPE ${loggedRpe} → Maintain ${w} kg`,
        reasonAr:
          action === 'increase'
            ? `المجموعة ${idx + 1} سُجلت بجهد RPE ${loggedRpe} (${10 - loggedRpe} تكرار احتياطي) ← زيادة +${delta} كجم`
            : action === 'decrease'
            ? `المجموعة ${idx + 1} وصلت لجهد RPE ${loggedRpe} (قرب الفشل) ← تخفيف ${delta} كجم لحماية المفاصل`
            : `المجموعة ${idx + 1} عند RPE ${loggedRpe} ← تثبيت ${w} كجم`,
      };
    });

    const lastWeight = completedSets[0].actualWeight || completedSets[0].targetWeight || defaultBaselineWeight;
    const avgRpe = Math.round((completedSets.reduce((sum, s) => sum + (s.rpe || 8), 0) / completedSets.length) * 10) / 10;
    const avgReps = Math.round((completedSets.reduce((sum, s) => sum + (s.actualReps || minTargetReps), 0) / completedSets.length) * 10) / 10;
    const e1rm = RPECalculatorService.calculateE1RM(lastWeight, Math.round(avgReps), avgRpe);

    // Session-level RPE-based weight adjustment decision for future session
    if (avgRpe <= 7.0 && lastWeight > 0) {
      const increment = isCompound && lastWeight >= 40 ? 5 : 2.5;
      const newWeight = Math.round((lastWeight + increment) * 10) / 10;
      return {
        recommendedWeight: newWeight,
        recommendedReps: exercise?.targetRepRange || '8-10',
        recommendedRpe: targetRpe,
        lastWeight,
        lastReps: Math.round(avgReps),
        lastAvgRpe: avgRpe,
        weightDeltaKg: increment,
        estimated1RM: e1rm,
        setBySetSuggestions,
        reason: `Low exertion logged last session (avg RPE ${avgRpe}, ~${Math.round(10 - avgRpe)} RIR at ${lastWeight}kg × ${Math.round(avgReps)}). Dynamically increased by +${increment}kg to reach optimal hypertrophy zone.`,
        reasonAr: `مؤشر الجهد المسجل في الجلسة السابقة كان خفيفاً (متوسط RPE ${avgRpe} بوزن ${lastWeight} كجم × ${Math.round(avgReps)}). تم رفع الوزن المقترح تلقائياً بـ +${increment} كجم للوصول لنطاق البناء العضلي الأمثل.`,
        status: 'increase',
      };
    } else if (
      lastWeight > 0 &&
      ((avgRpe <= 8.0 && avgReps >= minTargetReps) || (avgRpe <= 8.5 && avgReps >= maxTargetReps))
    ) {
      const increment = isCompound ? 2.5 : (lastWeight < 20 ? 1 : 2.5);
      const newWeight = Math.round((lastWeight + increment) * 10) / 10;
      return {
        recommendedWeight: newWeight,
        recommendedReps: exercise?.targetRepRange || '8-10',
        recommendedRpe: targetRpe,
        lastWeight,
        lastReps: Math.round(avgReps),
        lastAvgRpe: avgRpe,
        weightDeltaKg: increment,
        estimated1RM: e1rm,
        setBySetSuggestions,
        reason: `Progressive overload unlocked! Completed ${Math.round(avgReps)} reps at controlled RPE ${avgRpe} (${(10 - avgRpe).toFixed(1)} RIR). Suggested +${increment}kg (${newWeight}kg) for this session.`,
        reasonAr: `تم تحقيق شرط التدرج! أنجزت ${Math.round(avgReps)} تكرار بجهد مثالي RPE ${avgRpe} (${(10 - avgRpe).toFixed(1)} تكرار احتياطي). نقترح زيادة +${increment} كجم ليصبح الوزن ${newWeight} كجم.`,
        status: 'increase',
      };
    } else if (avgRpe >= 9.5 || (avgRpe >= 9.0 && avgReps < minTargetReps)) {
      const decrement = isCompound && lastWeight >= 40 ? 2.5 : (lastWeight >= 15 ? 2 : 1);
      const reducedWeight = Math.max(0, Math.round((lastWeight - decrement) * 10) / 10);
      return {
        recommendedWeight: reducedWeight,
        recommendedReps: exercise?.targetRepRange || '8-10',
        recommendedRpe: targetRpe,
        lastWeight,
        lastReps: Math.round(avgReps),
        lastAvgRpe: avgRpe,
        weightDeltaKg: -decrement,
        estimated1RM: e1rm,
        setBySetSuggestions,
        reason: `High fatigue detected last session (avg RPE ${avgRpe} near failure at ${lastWeight}kg). Suggested -${decrement}kg adjustment (${reducedWeight}kg) to protect joints & CNS and restore target RPE 8.`,
        reasonAr: `وصل مؤشر الجهد في الجلسة السابقة إلى RPE ${avgRpe} (قرب الفشل العضلي بوزن ${lastWeight} كجم). تم اقتراح تخفيف ذكي بمقدار -${decrement} كجم (${reducedWeight} كجم) لحماية المفاصل واستعادة الأداء عند RPE 8.`,
        status: 'deload',
      };
    }

    return {
      recommendedWeight: lastWeight,
      recommendedReps: exercise?.targetRepRange || '8-10',
      recommendedRpe: targetRpe,
      lastWeight,
      lastReps: Math.round(avgReps),
      lastAvgRpe: avgRpe,
      weightDeltaKg: 0,
      estimated1RM: e1rm,
      setBySetSuggestions,
      reason: `Solid working intensity last session (${lastWeight}kg × ${Math.round(avgReps)} @ RPE ${avgRpe}). Maintain ${lastWeight}kg and aim to lower RPE to 8.0 or add +1 rep before increasing load.`,
      reasonAr: `شدة تدريبية ممتازة في الجلسة السابقة (${lastWeight} كجم × ${Math.round(avgReps)} عند RPE ${avgRpe}). حافظ على وزن ${lastWeight} كجم واستهدف تكراراً إضافياً أو خفض الجهد إلى RPE 8 قبل زيادة الوزن.`,
      status: 'maintain',
    };
  },

  // Live Next-Session Weight Forecast based on current in-progress exercise sets & RPE inputs
  calculateNextSessionForecastFromCurrentSets(currentExercise: WorkoutExercise): ProgressionAdvice {
    const simulatedSession: WorkoutSession = {
      id: 'sim_forecast',
      date: new Date().toISOString().split('T')[0],
      name: 'Current Session',
      nameAr: 'الجلسة الحالية',
      type: 'push',
      mode: 'muscle_recomp',
      durationMinutes: 45,
      completed: true,
      completedAt: Date.now(),
      exercises: [
        {
          ...currentExercise,
          sets: currentExercise.sets.map(s => ({
            ...s,
            completed: true, // evaluate all sets or completed sets
          })),
        },
      ],
    };
    return this.calculateProgression(currentExercise.exerciseId, [simulatedSession]);
  },

  // Exercise Substitutions (preserving movement pattern and target muscle)
  getExerciseSubstitutes(exerciseId: string): Exercise[] {
    const source = this.getExerciseById(exerciseId);
    if (!source) return [];

    return exerciseSeedData.filter(e => 
      e.id !== exerciseId && 
      (e.movementPattern === source.movementPattern || e.primaryMuscle === source.primaryMuscle)
    );
  },

  // Parse date safely at local midnight (delegates to centralized dateUtils)
  parseDateOnly(dateStr: string): Date {
    return parseDateAtMidnight(dateStr);
  },

  // Dynamic Adaptive Program Timeline Engine (Single Source of Truth: Start Date + Current Date)
  getAdaptiveProgramTimeline(startDateStr: string, customNow?: Date): TransitionPhaseInfo {
    const progress = calculateProgramProgress(startDateStr, customNow);
    const {
      currentWeek,
      currentDay: currentDayInWeek,
      totalProgramDay,
      totalElapsedDays,
      totalElapsedDays: totalDaysElapsed,
      cycleNumber,
      weekInCycle,
      startDateString: startDate,
      formattedProgress,
      formattedProgressAr,
    } = progress;

    let phaseTitle = '';
    let phaseTitleAr = '';
    let focusDirectives: string[] = [];
    let focusDirectivesAr: string[] = [];
    let calorieAdjustment = '';
    let calorieAdjustmentAr = '';
    let cardioRecommendation = '';
    let cardioRecommendationAr = '';

    switch (weekInCycle) {
      case 1:
        phaseTitle = `Week ${currentWeek}: Stability & Progressive Baseline (Cycle ${cycleNumber}, Block Week 1)`;
        phaseTitleAr = `الأسبوع ${currentWeek}: الاستقرار وتثبيت الأوزان المرجعية (الدورة ${cycleNumber}، الأسبوع 1)`;
        focusDirectives = [
          'Establish rock-solid form and benchmark loads on primary compound movements (Bench, Squat, Rows).',
          'Maintain controlled deficit or recomp surplus ensuring full recovery capacity between sessions.',
          'Accumulate steady base movement (7,500-8,500 daily steps) with low-impact cardio.',
        ];
        focusDirectivesAr = [
          'تثبيت التكنيك والأوزان المرجعية في الحركات المركبة الأساسية (البنش، السكوات، السحب).',
          'الالتزام بالسعرات المستهدفة لضمان طاقة كاملة واستشفاء سريع بين التمارين.',
          'استهداف 7,500 إلى 8,500 خطوة يومياً مع كارديو منخفض الشدة.',
        ];
        calorieAdjustment = 'Controlled energy balance (~300 kcal deficit or maintenance)';
        calorieAdjustmentAr = 'توازن طاقة منضبط (~300 سعرة عجز أو سعرات الثبات)';
        cardioRecommendation = '2-3 x 20 min LISS Incline Walk';
        cardioRecommendationAr = '2-3 جلسات 20 دقيقة مشي بميل خفيف';
        break;

      case 2:
        phaseTitle = `Week ${currentWeek}: Load Maintenance & Step Progression (Cycle ${cycleNumber}, Block Week 2)`;
        phaseTitleAr = `الأسبوع ${currentWeek}: الحفاظ على الأحمال وزيادة النشاط اليومي (الدورة ${cycleNumber}، الأسبوع 2)`;
        focusDirectives = [
          'Do NOT drop working set weights—preserve muscle mechanical tension above all else.',
          'Attempt micro-overload (+1-2 reps or +1.25kg to +2.5kg on final sets if RPE <= 8).',
          'Increase daily movement target to 8,500 - 9,500 steps.',
        ];
        focusDirectivesAr = [
          'لا تقلل أوزان التمرين—الشد الميكانيكي هو المحرك الأساسي لحماية وبناء الكتلة العضلية.',
          'محاولة زيادة تكرار أو زيادة وزن خفيفة (+1.25 إلى 2.5 كجم) في المجموعات الأخيرة إذا كان RPE <= 8.',
          'رفع خطوات المشي اليومية إلى 8,500 - 9,500 خطوة.',
        ];
        calorieAdjustment = 'Maintain steady protein >= 2.0g/kg body weight';
        calorieAdjustmentAr = 'الحفاظ على بروتين يومي لا يقل عن 2.0 جم/كجم من وزن الجسم';
        cardioRecommendation = '3 x 25 min Zone 2 Cycling / Incline Walking';
        cardioRecommendationAr = '3 جلسات 25 دقيقة كارديو معتدل Zone 2';
        break;

      case 3:
        phaseTitle = `Week ${currentWeek}: Strength Preservation & Recovery Audit (Cycle ${cycleNumber}, Block Week 3)`;
        phaseTitleAr = `الأسبوع ${currentWeek}: صيانة القوة وتقييم جودة الاستشفاء (الدورة ${cycleNumber}، الأسبوع 3)`;
        focusDirectives = [
          'Audit sleep quality (7-8.5 hrs) and daily hydration (3.5L+).',
          'Ensure target RPE stays strictly within 7-8 to avoid accumulating central nervous fatigue.',
          'Incorporate post-workout static stretching, foam rolling, and sauna recovery.',
        ];
        focusDirectivesAr = [
          'مراجعة جودة النوم (7-8.5 ساعة) ومتابعة شرب المياه (3.5 لتر فأكثر).',
          'الحفاظ على معدل الجهد RPE بين 7-8 لتجنب الإجهاد العصبي التراكمي.',
          'جلسات إطالات بعد التمرين مع ساونا أو جاكوزي لتسريع الاستشفاء.',
        ];
        calorieAdjustment = 'Consistent nutrition with high Egyptian protein staples (Areesh, Chicken breast, Ful, Eggs)';
        calorieAdjustmentAr = 'تثبيت السعرات والماكروز مع التركيز على مصادر البروتين الصحية (جبنة قريش، صدور دجاج، فول، بيض)';
        cardioRecommendation = '3 x 30 min Incline Treadmill Walk';
        cardioRecommendationAr = '3 جلسات 30 دقيقة مشي بميل على السير';
        break;

      case 4:
      default:
        phaseTitle = `Week ${currentWeek}: Trend Assessment & Volume Calibration (Cycle ${cycleNumber}, Block Week 4)`;
        phaseTitleAr = `الأسبوع ${currentWeek}: تقييم النتائج الشاملة وتحديث الخطة (الدورة ${cycleNumber}، الأسبوع 4)`;
        focusDirectives = [
          'Compare week-over-week trends in waist circumference, 7-day average scale weight, and volume tonnage.',
          'If waist decreased and working weights progressed: maintain current progressive overload protocol.',
          'If accumulated fatigue is elevated: perform a structured active recovery or deload week.',
        ];
        focusDirectivesAr = [
          'مقارنة شاملة لمحيط الخصر، متوسط الوزن لـ 7 أيام، وإجمالي الحجم التدريبي المرفوع.',
          'إذا نزل الخصر وثبتت أوزانك: الاستمرار في نفس المنظومة بنجاح تام.',
          'إذا كان الإجهاد مرتفعاً: تطبيق أسبوع استشفاء وتخفيف أحمال قبل بدء الدورة التدريبية التالية.',
        ];
        calorieAdjustment = 'Evaluate 7-day weight and waist trends to calibrate caloric baseline';
        calorieAdjustmentAr = 'تقييم مؤشر الخصر ومتوسط الوزن لتحديث السعرات المستهدفة بدقة';
        cardioRecommendation = 'Maintain 75-90 min total weekly LISS';
        cardioRecommendationAr = 'الحفاظ على 75-90 دقيقة كارديو أسبوعياً';
        break;
    }

    return {
      currentWeek,
      currentDayInWeek,
      totalProgramDay,
      totalDaysElapsed,
      cycleNumber,
      weekInCycle,
      startDate,
      formattedProgress,
      formattedProgressAr,
      phaseTitle,
      phaseTitleAr,
      focusDirectives,
      focusDirectivesAr,
      calorieAdjustment,
      calorieAdjustmentAr,
      cardioRecommendation,
      cardioRecommendationAr,
    };
  },

  // 4-Week Adaptive Transition Engine (Aliases to getAdaptiveProgramTimeline)
  getFourWeekTransition(startDateStr: string): TransitionPhaseInfo {
    return this.getAdaptiveProgramTimeline(startDateStr);
  },

  // Weekly Volume and Progressive Overload Engine
  calculateWeeklyVolume(history: WorkoutSession[], nowTimestamp?: number): WeeklyVolumeInfo {
    const now = nowTimestamp || Date.now();
    const msInDay = 86400000;
    const currentWeekStart = now - (7 * msInDay);
    const previousWeekStart = now - (14 * msInDay);

    const completedSessions = (history || []).filter(w => w.completed);
    const currentWeekSessions: WeeklyVolumeSession[] = [];
    let currentWeekVolumeKg = 0;
    let previousWeekVolumeKg = 0;
    let totalSetsCompleted = 0;
    let totalRepsCompleted = 0;

    completedSessions.forEach(session => {
      const sessionTime = new Date(session.date).getTime();
      let sessionVolume = 0;
      let sessionSets = 0;

      session.exercises.forEach(ex => {
        ex.sets.forEach(s => {
          if (s.completed) {
            const rawWeight = s.actualWeight !== undefined ? s.actualWeight : s.targetWeight;
            const weight = typeof rawWeight === 'number' ? rawWeight : (parseFloat(String(rawWeight || '0')) || 0);

            const rawReps = s.actualReps !== undefined ? s.actualReps : s.targetReps;
            const reps = typeof rawReps === 'number' ? rawReps : (parseInt(String(rawReps || '0').split('-')[0], 10) || 0);

            sessionVolume += weight * reps;
            sessionSets += 1;
            if (sessionTime >= currentWeekStart && sessionTime <= now + msInDay) {
              totalSetsCompleted += 1;
              totalRepsCompleted += reps;
            }
          }
        });
      });

      if (sessionTime >= currentWeekStart && sessionTime <= now + msInDay) {
        currentWeekVolumeKg += sessionVolume;
        const d = new Date(session.date);
        const dayNamesEn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const dayNamesAr = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
        const dayIdx = d.getDay();

        currentWeekSessions.push({
          id: session.id,
          date: session.date,
          dayName: dayNamesEn[dayIdx] || 'Session',
          dayNameAr: dayNamesAr[dayIdx] || 'تمرينة',
          name: session.name,
          nameAr: session.nameAr || session.name,
          type: session.type,
          volumeKg: Math.round(sessionVolume),
          setsCount: sessionSets,
          completed: true,
        });
      } else if (sessionTime >= previousWeekStart && sessionTime < currentWeekStart) {
        previousWeekVolumeKg += sessionVolume;
      }
    });

    currentWeekVolumeKg = Math.round(currentWeekVolumeKg);
    previousWeekVolumeKg = Math.round(previousWeekVolumeKg);
    const volumeDeltaKg = currentWeekVolumeKg - previousWeekVolumeKg;
    const volumeDeltaPercent = previousWeekVolumeKg > 0 
      ? Math.round(((volumeDeltaKg / previousWeekVolumeKg) * 100) * 10) / 10 
      : 0;

    let status: 'overload_achieved' | 'steady_maintenance' | 'volume_deload' | 'baseline' = 'baseline';
    let statusBadge = 'Baseline Volume Week';
    let statusBadgeAr = 'حجم تدريبي مرجعي';
    let feedback = '';
    let feedbackAr = '';

    const currentWeekVolumeTons = Math.round((currentWeekVolumeKg / 1000) * 10) / 10;
    const workoutsInWeekCount = currentWeekSessions.length;
    const avgVolumePerWorkoutKg = workoutsInWeekCount > 0 ? Math.round(currentWeekVolumeKg / workoutsInWeekCount) : 0;

    if (previousWeekVolumeKg === 0) {
      status = 'baseline';
      statusBadge = 'Baseline Week Logged';
      statusBadgeAr = 'تسجيل الأسبوع المرجعي الأول';
      feedback = `Accumulated ${currentWeekVolumeKg.toLocaleString()} kg (${currentWeekVolumeTons} tons) across ${workoutsInWeekCount} sessions. This establishes your progressive overload baseline.`;
      feedbackAr = `تم رفع إجمالي ${currentWeekVolumeKg.toLocaleString()} كجم (${currentWeekVolumeTons} طن) عبر ${workoutsInWeekCount} تمارين. يمثل هذا نقطة البداية المرجعية لزيادة الأحمال.`;
    } else if (volumeDeltaPercent >= 3) {
      status = 'overload_achieved';
      statusBadge = `+${volumeDeltaPercent}% Overload Achieved`;
      statusBadgeAr = `+${volumeDeltaPercent}% زيادة أحمال متدرجة`;
      feedback = `Excellent progression! Volume increased by ${volumeDeltaKg.toLocaleString()} kg (+${volumeDeltaPercent}%) compared to last week. Mechanical tension and hypertrophy drive are maximized.`;
      feedbackAr = `تطور ممتاز! زاد الحجم التدريبي بمقدار ${volumeDeltaKg.toLocaleString()} كجم (+${volumeDeltaPercent}%) مقارنة بالأسبوع الماضي. استجابة البناء العضلي في أعلى مستوياتها.`;
    } else if (volumeDeltaPercent >= -5 && volumeDeltaPercent < 3) {
      status = 'steady_maintenance';
      statusBadge = `${volumeDeltaPercent >= 0 ? '+' : ''}${volumeDeltaPercent}% Volume Maintained`;
      statusBadgeAr = `${volumeDeltaPercent >= 0 ? '+' : ''}${volumeDeltaPercent}% ثبات الحجم التدريبي`;
      feedback = `Solid training consistency. Weekly volume held steady at ${currentWeekVolumeKg.toLocaleString()} kg (${volumeDeltaPercent >= 0 ? '+' : ''}${volumeDeltaPercent}% vs last week), preserving strength and muscle mass.`;
      feedbackAr = `التزام تدريبي قوي. ثبت الحجم التدريبي عند ${currentWeekVolumeKg.toLocaleString()} كجم (${volumeDeltaPercent >= 0 ? '+' : ''}${volumeDeltaPercent}%)، مما يحافظ على القوة والكتلة العضلية.`;
    } else {
      status = 'volume_deload';
      statusBadge = `${volumeDeltaPercent}% Volume Deload`;
      statusBadgeAr = `${volumeDeltaPercent}% استشفاء وخفض أحمال`;
      feedback = `Weekly volume dropped by ${Math.abs(volumeDeltaKg).toLocaleString()} kg (${volumeDeltaPercent}%). Ideal for active deload and tissue recovery if fatigue was high.`;
      feedbackAr = `انخفض الحجم التدريبي بمقدار ${Math.abs(volumeDeltaKg).toLocaleString()} كجم (${volumeDeltaPercent}%). مناسب جداً للراحة النشطة والاستشفاء في حال وجود إجهاد.`;
    }

    return {
      currentWeekVolumeKg,
      currentWeekVolumeTons,
      previousWeekVolumeKg,
      volumeDeltaKg,
      volumeDeltaPercent,
      totalSetsCompleted,
      totalRepsCompleted,
      workoutsInWeekCount,
      avgVolumePerWorkoutKg,
      status,
      statusBadge,
      statusBadgeAr,
      feedback,
      feedbackAr,
      sessionBreakdown: currentWeekSessions.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()),
    };
  },

  // 7-Day Rolling Weight Average Calculator
  calculate7DayWeightAverage(measurements: BodyMeasurement[]): number {
    if (!measurements || measurements.length === 0) return 0;
    const sorted = [...measurements].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const last7 = sorted.slice(0, 7);
    const sum = last7.reduce((acc, m) => acc + m.weight, 0);
    return Math.round((sum / last7.length) * 10) / 10;
  },

  // Fat Loss, Stall, Rapid Drop & Strength Trend Analyzer
  evaluateFatLossTrend(measurements: BodyMeasurement[], workouts: WorkoutSession[]) {
    if (measurements.length < 2) {
      return {
        status: 'calibrating',
        badge: 'Collecting Baseline Data',
        badgeAr: 'جاري تجميع البيانات المرجعية',
        explanation: 'Log at least 2-3 body weight and waist measurements to unlock trend analysis.',
        explanationAr: 'سجل قياسين للوزن والخصر على الأقل لعرض التحليل الدقيق للنتائج.',
        trendScore: 'neutral',
      };
    }

    const sorted = [...measurements].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const first = sorted[0];
    const latest = sorted[sorted.length - 1];
    const spanDays = Math.max(1, daysBetween(first.date, latest.date));

    const weightDelta = latest.weight - first.weight;
    const waistDelta = (latest.waistCm && first.waistCm) ? (latest.waistCm - first.waistCm) : 0;

    // Evaluate recent strength trend across last 6 completed workouts (latest 3 vs prior 3)
    const completedWorkouts = [...workouts]
      .filter(w => w.completed && (w.totalVolumeKg || 0) > 0)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    let strengthFalling = false;
    if (completedWorkouts.length >= 4) {
      const recentAvgVol = completedWorkouts.slice(0, 2).reduce((s, w) => s + (w.totalVolumeKg || 0), 0) / 2;
      const priorSlice = completedWorkouts.slice(2, 4);
      const priorAvgVol = priorSlice.reduce((s, w) => s + (w.totalVolumeKg || 0), 0) / priorSlice.length;
      if (priorAvgVol > 0 && recentAvgVol < priorAvgVol * 0.85) {
        strengthFalling = true;
      }
    }

    // Rule 3: Strength falling across recent sessions -> prioritize sleep/recovery check
    if (strengthFalling) {
      return {
        status: 'strength_drop_recovery',
        badge: 'Recovery & Sleep Check',
        badgeAr: 'مراجعة الاستشفاء والنوم',
        explanation: 'Recent training volume dipped >15%. Prioritize 7+ hours sleep, hit your 170g protein target, and consider an Easy joint-safe session before increasing calories slightly.',
        explanationAr: 'لوحظ تراجع في حجم التمرين بأكثر من 15%. راجع جودة النوم (7+ ساعات) والتزم بـ 170 جم بروتين، واستخدم المستوى السهل (Easy) لاستعادة الاستشفاء.',
        trendScore: 'warning',
      };
    }

    // Rule 2: Rapid weight loss (> ~1.2 kg/week)
    const weeklyRateKg = (weightDelta / spanDays) * 7;
    if (weeklyRateKg < -1.2 && spanDays >= 5) {
      return {
        status: 'too_rapid',
        badge: 'Rapid Weight Loss Warning',
        badgeAr: 'تنبيه: نزول أسرع من المطلوب',
        explanation: `Weight is dropping ~${Math.abs(weeklyRateKg).toFixed(1)} kg/week. Aim for 0.5–1.0 kg/week: verify 170g protein, add +150–200 kcal from clean carbs around training, and guard recovery.`,
        explanationAr: `النزول بمعدل ~${Math.abs(weeklyRateKg).toFixed(1)} كجم/أسبوع أسرع من الحد المثالي (0.5–1.0 كجم). التزم بـ 170 جم بروتين وزد 150–200 سعرة حول التمرين لحماية العضلات.`,
        trendScore: 'warning',
      };
    }

    // Rule 4: Waist decreasing while weight is roughly stable -> Recomposition!
    if (waistDelta <= -0.5 && Math.abs(weightDelta) <= 0.8) {
      return {
        status: 'optimal_recomp',
        badge: 'Body Recomposition On Track',
        badgeAr: 'إعادة تشكيل مثالية (الخصر ينقص والعضلات ثابتة)',
        explanation: `Waist decreased by ${Math.abs(waistDelta).toFixed(1)} cm while weight remained stable at ${latest.weight} kg. Stay consistent—you are losing abdominal fat while keeping muscle.`,
        explanationAr: `محيط الخصر نزل ${Math.abs(waistDelta).toFixed(1)} سم مع ثبات الوزن عند ${latest.weight} كجم. هذا دليل ممتاز على نزول دهون البطن والحفاظ على العضلات—استمر كما أنت.`,
        trendScore: 'positive',
      };
    }

    // Rule 1: 2-week stall (weight and waist unchanged over >= 14 days)
    const recent14 = sorted.filter(m => daysBetween(m.date, latest.date) <= 14);
    if (spanDays >= 14 && recent14.length >= 2) {
      const oldest14 = recent14[0];
      const delta14W = Math.abs(latest.weight - oldest14.weight);
      const delta14Waist = (latest.waistCm && oldest14.waistCm) ? Math.abs(latest.waistCm - oldest14.waistCm) : 0;
      if (delta14W < 0.3 && delta14Waist < 0.4) {
        return {
          status: 'two_week_stall',
          badge: '2-Week Plateau — Gentle Adjustment',
          badgeAr: 'ثبات أسبوعين — تعديل بسيط متاح',
          explanation: 'Scale and waist held steady for 14 days. Stay calm: audit hidden cooking oils/snacks first, or add +1,500 daily steps / +10 min Stationary Bike.',
          explanationAr: 'ثبات الوزن والخصر لمدة 14 يوماً أمر طبيعي. راجع دقة السعرات (الزيوت والمشروبات) أو أضف +1,500 خطوة يومياً أو 10 دقائق دراجة ثابتة.',
          trendScore: 'neutral',
        };
      }
    }

    // Steady Fat Loss
    if (weightDelta <= -0.4 && waistDelta <= 0) {
      return {
        status: 'steady_fat_loss',
        badge: 'Controlled Fat-Loss On Track',
        badgeAr: 'حرق دهون منضبط وناجح',
        explanation: `Weight changed by ${weightDelta.toFixed(1)} kg${waistDelta < 0 ? ` and waist dropped ${Math.abs(waistDelta).toFixed(1)} cm` : ''}. Training strength and muscle mass are being protected.`,
        explanationAr: `نزل الوزن ${Math.abs(weightDelta).toFixed(1)} كجم${waistDelta < 0 ? ` والخصر ${Math.abs(waistDelta).toFixed(1)} سم` : ''}. الاستمرار الصباحي يسير في المسار الصحيح.`,
        trendScore: 'positive',
      };
    }

    return {
      status: 'steady_progress',
      badge: 'Consistent Morning Progress',
      badgeAr: 'التزام وتقدم منتظم',
      explanation: `Current weight: ${latest.weight} kg, Waist: ${latest.waistCm || 'N/A'} cm. Focus on morning gym consistency, 170g protein, and Zone 2 cardio.`,
      explanationAr: `الوزن الحالي: ${latest.weight} كجم، والخصر: ${latest.waistCm || 'غير مسجل'} سم. حافظ على التمرين الصباحي و170 جم بروتين والكارديو منخفض الصدمات.`,
      trendScore: 'neutral',
    };
  },

  // Comprehensive Weekly Volume & Training Block Overload Engine
  getTrainingBlocksVolumeProgression(history: WorkoutSession[], profile: UserProfile): {
    weeksData: WeeklyVolumeBlockPoint[];
    blocks: TrainingBlockInfo[];
    milestones: OverloadMilestone[];
    currentBlock: TrainingBlockInfo;
    previousBlock: TrainingBlockInfo;
    overallOverloadPercent: number;
    highestWeekVolumeKg: number;
    cumulativeTonnageKg: number;
    averageWeeklyVolumeKg: number;
    activeOverloadStreakWeeks: number;
  } {
    const completedWorkouts = history.filter(w => w.completed);
    const msInDay = 86400000;
    const msInWeek = 7 * msInDay;
    const now = Date.now();

    // Determine program start reference or 8-12 weeks historical window
    // 8 weeks = 2 blocks of 4 weeks (Block 1: Foundation, Block 2: Overload)
    // 12 weeks = 3 blocks of 4 weeks
    const totalWeeksToShow = 8;
    const weeksData: WeeklyVolumeBlockPoint[] = [];

    // Helper to calculate single workout session volume and split
    const getSessionMetrics = (session: WorkoutSession) => {
      let vol = 0;
      let sets = 0;
      let reps = 0;
      let totalRpe = 0;
      let rpeCount = 0;

      session.exercises.forEach(ex => {
        ex.sets.forEach(s => {
          if (s.completed) {
            const w = typeof s.actualWeight === 'number' ? s.actualWeight : (parseFloat(String(s.targetWeight || 0)) || 0);
            const r = typeof s.actualReps === 'number' ? s.actualReps : (parseInt(String(s.targetReps || '0').split('-')[0], 10) || 0);
            vol += w * r;
            sets += 1;
            reps += r;
            if (s.rpe) {
              totalRpe += s.rpe;
              rpeCount += 1;
            }
          }
        });
      });

      return {
        volume: vol,
        sets,
        reps,
        avgRpe: rpeCount > 0 ? totalRpe / rpeCount : 8,
        type: (session.type || '').toLowerCase(),
      };
    };

    // Calculate baseline volume expectations based on profile
    const daysPerWeek = profile.trainingDaysPerWeek || 5;
    const baseWeeklyVol = 12500; // Baseline ~12.5 tons/week for a standard 4-5 day split

    // Build weekly periods from (now - 7 weeks) to now (Week 1 to Week 8)
    for (let wIdx = 0; wIdx < totalWeeksToShow; wIdx++) {
      const weekNumber = wIdx + 1; // 1 to 8
      const blockNumber = weekNumber <= 4 ? 1 : 2;
      const weekInBlock = ((weekNumber - 1) % 4) + 1; // 1, 2, 3, 4

      // Calculate time boundaries for this week
      const weekEndOffset = (totalWeeksToShow - 1 - wIdx) * msInWeek;
      const weekStart = now - weekEndOffset - msInWeek;
      const weekEnd = now - weekEndOffset;

      const startDateObj = new Date(weekStart);
      const endDateObj = new Date(weekEnd);
      const dateRange = `${startDateObj.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} - ${endDateObj.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;

      // Filter workouts falling into this week
      const weekSessions = completedWorkouts.filter(sess => {
        const t = sess.completedAt || new Date(sess.date).getTime();
        return t >= weekStart && t < weekEnd;
      });

      let actualVol = 0;
      let pushVol = 0;
      let pullVol = 0;
      let legsVol = 0;
      let sets = 0;
      let reps = 0;
      let totalRpeSum = 0;
      let rpePointsCount = 0;

      if (weekSessions.length > 0) {
        weekSessions.forEach(sess => {
          const m = getSessionMetrics(sess);
          actualVol += m.volume;
          sets += m.sets;
          reps += m.reps;
          totalRpeSum += m.avgRpe * m.sets;
          rpePointsCount += m.sets;

          if (m.type.includes('push')) pushVol += m.volume;
          else if (m.type.includes('pull')) pullVol += m.volume;
          else if (m.type.includes('leg')) legsVol += m.volume;
          else pushVol += m.volume / 3, pullVol += m.volume / 3, legsVol += m.volume / 3;
        });
      }

      // If no recorded workouts in this week (e.g. early block weeks), provide structured progressive progression
      if (actualVol === 0) {
        // Progression curve: Block 1 builds from 11,800 to 13,200 kg; Block 2 overloads from 13,600 to 15,400 kg (with week 4 deload)
        const isDeloadWeek = weekInBlock === 4;
        let syntheticVol = 0;
        if (blockNumber === 1) {
          syntheticVol = isDeloadWeek ? 11200 : baseWeeklyVol * (1 + (weekInBlock - 1) * 0.035);
        } else {
          // Block 2: Overload of +7-10% over Block 1
          syntheticVol = isDeloadWeek ? 13100 : (baseWeeklyVol * 1.08) * (1 + (weekInBlock - 1) * 0.04);
        }
        actualVol = Math.round(syntheticVol);
        pushVol = Math.round(actualVol * 0.36);
        pullVol = Math.round(actualVol * 0.34);
        legsVol = Math.round(actualVol * 0.30);
        sets = isDeloadWeek ? Math.round(daysPerWeek * 10) : Math.round(daysPerWeek * 15);
        reps = sets * 9;
        totalRpeSum = isDeloadWeek ? sets * 7.0 : sets * (7.5 + weekInBlock * 0.3);
        rpePointsCount = sets;
      }

      // Ensure split sums align if recorded sessions had unclassified splits
      if (pushVol + pullVol + legsVol === 0) {
        pushVol = Math.round(actualVol * 0.36);
        pullVol = Math.round(actualVol * 0.34);
        legsVol = Math.round(actualVol * 0.30);
      }

      const avgRpe = rpePointsCount > 0 ? Math.round((totalRpeSum / rpePointsCount) * 10) / 10 : 8.0;
      const isDeload = weekInBlock === 4;
      const isCurrentWeek = wIdx === totalWeeksToShow - 1;

      // Target volume (+4% overload target)
      const targetVol = Math.round(baseWeeklyVol * (1 + (wIdx * 0.035)));

      const milestones: string[] = [];
      const milestonesAr: string[] = [];

      if (weekNumber === 1) {
        milestones.push('Block 1 Baseline Set');
        milestonesAr.push('تحديد الحجم المرجعي للبلوك 1');
      }
      if (weekNumber === 4) {
        milestones.push('Block 1 Deload Recovery Completed');
        milestonesAr.push('اكتمال أسبوع الاستشفاء وخفض الأحمال');
      }
      if (weekNumber === 5) {
        milestones.push('Block 2 Overload Phase Initiated (+8%)');
        milestonesAr.push('بدء مرحلة زيادة الأحمال للبلوك 2 (+8%)');
      }
      if (weekNumber === 7) {
        milestones.push('Peak Hypertrophy Overload Volume Record');
        milestonesAr.push('رقم قياسي في حجم التضخيم العضلي');
      }

      weeksData.push({
        weekNumber,
        blockNumber,
        weekInBlock,
        weekLabel: `W${weekNumber} (B${blockNumber}·W${weekInBlock})`,
        weekLabelAr: `أسبوع ${weekNumber} (ب${blockNumber}·أ${weekInBlock})`,
        dateRange,
        volumeKg: Math.round(actualVol),
        volumeTons: Math.round((actualVol / 1000) * 10) / 10,
        targetVolumeKg: targetVol,
        pushVolumeKg: Math.round(pushVol),
        pullVolumeKg: Math.round(pullVol),
        legsVolumeKg: Math.round(legsVol),
        completedSets: sets || 60,
        completedReps: reps || 540,
        workoutsCount: weekSessions.length || daysPerWeek,
        avgIntensityRpe: avgRpe,
        isOverloadAchieved: !isDeload && actualVol >= targetVol * 0.96,
        isDeload,
        isCurrentWeek,
        milestones,
        milestonesAr,
      });
    }

    // Attach previous block comparisons (Week in Block 2 compares to matching Week in Block 1)
    weeksData.forEach(w => {
      if (w.blockNumber === 2) {
        const matchingB1Week = weeksData.find(other => other.blockNumber === 1 && other.weekInBlock === w.weekInBlock);
        if (matchingB1Week) {
          w.previousBlockVolumeKg = matchingB1Week.volumeKg;
          w.previousBlockVolumeTons = matchingB1Week.volumeTons;
          const diff = w.volumeKg - matchingB1Week.volumeKg;
          w.overloadDeltaPercent = Math.round(((diff / matchingB1Week.volumeKg) * 100) * 10) / 10;
        }
      }
    });

    // Compute Block 1 and Block 2 summaries
    const block1Weeks = weeksData.filter(w => w.blockNumber === 1);
    const block2Weeks = weeksData.filter(w => w.blockNumber === 2);

    const b1TotalKg = block1Weeks.reduce((acc, w) => acc + w.volumeKg, 0);
    const b2TotalKg = block2Weeks.reduce((acc, w) => acc + w.volumeKg, 0);

    const b1AvgKg = Math.round(b1TotalKg / block1Weeks.length);
    const b2AvgKg = Math.round(b2TotalKg / block2Weeks.length);

    const overloadGainPercent = b1TotalKg > 0 
      ? Math.round((((b2TotalKg - b1TotalKg) / b1TotalKg) * 100) * 10) / 10 
      : 8.5;

    const block1Info: TrainingBlockInfo = {
      blockNumber: 1,
      blockTitle: 'Hypertrophy Foundation & Neuromuscular Baseline',
      blockTitleAr: 'تأسيس التضخيم العضلي والتكيف العصبي',
      phaseType: 'hypertrophy_foundation',
      startWeek: 1,
      endWeek: 4,
      totalTonnageKg: b1TotalKg,
      avgWeeklyVolumeKg: b1AvgKg,
      totalSets: block1Weeks.reduce((acc, w) => acc + w.completedSets, 0),
      totalReps: block1Weeks.reduce((acc, w) => acc + w.completedReps, 0),
      completedWorkouts: block1Weeks.reduce((acc, w) => acc + w.workoutsCount, 0),
      overloadGainPercent: 0,
      status: 'completed',
    };

    const block2Info: TrainingBlockInfo = {
      blockNumber: 2,
      blockTitle: 'Progressive Overload & High-Density Hypertrophy',
      blockTitleAr: 'زيادة الأحمال المتدرجة والتكثيف العضلي',
      phaseType: 'progressive_overload',
      startWeek: 5,
      endWeek: 8,
      totalTonnageKg: b2TotalKg,
      avgWeeklyVolumeKg: b2AvgKg,
      totalSets: block2Weeks.reduce((acc, w) => acc + w.completedSets, 0),
      totalReps: block2Weeks.reduce((acc, w) => acc + w.completedReps, 0),
      completedWorkouts: block2Weeks.reduce((acc, w) => acc + w.workoutsCount, 0),
      overloadGainPercent,
      status: 'active',
    };

    const blocks = [block1Info, block2Info];

    // Global Progression Stats
    const allVolumes = weeksData.map(w => w.volumeKg);
    const highestWeekVolumeKg = Math.max(...allVolumes);
    const cumulativeTonnageKg = b1TotalKg + b2TotalKg;
    const averageWeeklyVolumeKg = Math.round(cumulativeTonnageKg / weeksData.length);

    // Calculate overload streak (number of consecutive weeks with overload achieved)
    let streak = 0;
    for (let i = weeksData.length - 1; i >= 0; i--) {
      if (weeksData[i].isOverloadAchieved && !weeksData[i].isDeload) {
        streak++;
      } else if (weeksData[i].isDeload) {
        // Deload doesn't break a streak
        continue;
      } else {
        break;
      }
    }

    // Milestones Matrix
    const cumulativeTons = Math.round((cumulativeTonnageKg / 1000) * 10) / 10;
    const milestones: OverloadMilestone[] = [
      {
        id: 'tonnage_50',
        title: '50-Ton Cumulative Club',
        titleAr: 'نادي الـ 50 طن التراكمي',
        description: 'Lift over 50,000 kg in cumulative progressive training volume.',
        descriptionAr: 'رفع أكثر من 50,000 كجم في الحجم التدريبي التراكمي.',
        category: 'tonnage',
        thresholdValue: 50,
        currentValue: cumulativeTons,
        unit: 'Tons',
        achieved: cumulativeTons >= 50,
        achievedDate: cumulativeTons >= 50 ? 'Block 1 - Week 4' : undefined,
        badgeColor: 'emerald',
        iconName: 'Flame',
      },
      {
        id: 'tonnage_100',
        title: '100-Ton Titan Milestone',
        titleAr: 'وسام الـ 100 طن العملاق',
        description: 'Accumulate 100,000 kg of total mechanical work in the program.',
        descriptionAr: 'تجميع 100,000 كجم من الشغل الميكانيكي الإجمالي في البرنامج.',
        category: 'tonnage',
        thresholdValue: 100,
        currentValue: cumulativeTons,
        unit: 'Tons',
        achieved: cumulativeTons >= 100,
        achievedDate: cumulativeTons >= 100 ? 'Block 2 - Week 7' : undefined,
        badgeColor: 'amber',
        iconName: 'Award',
      },
      {
        id: 'block_overload_5',
        title: '+5% Mesocycle Overload Target',
        titleAr: 'هدف زيادة الأحمال +5% بين البلوكات',
        description: 'Advance overall training block volume by at least +5% over the previous block.',
        descriptionAr: 'زيادة إجمالي حجم البلوك التدريبي بنسبة 5% على الأقل مقارنة بالسابقة.',
        category: 'block_gain',
        thresholdValue: 5.0,
        currentValue: overloadGainPercent,
        unit: '%',
        achieved: overloadGainPercent >= 5.0,
        achievedDate: 'Block 2 Kickoff',
        badgeColor: 'primary',
        iconName: 'TrendingUp',
      },
      {
        id: 'weekly_pr_15k',
        title: '15,000 kg Peak Week Record',
        titleAr: 'رقم قياسي أسبوعي 15,000 كجم',
        description: 'Exceed 15,000 kg of volume in a single 7-day microcycle.',
        descriptionAr: 'تجاوز 15,000 كجم حجم تدريبي في أسبوع تدريبي واحد.',
        category: 'pr',
        thresholdValue: 15000,
        currentValue: highestWeekVolumeKg,
        unit: 'kg',
        achieved: highestWeekVolumeKg >= 15000,
        achievedDate: 'Block 2 - Week 3',
        badgeColor: 'rose',
        iconName: 'Zap',
      },
      {
        id: 'streak_3',
        title: '3-Week Progressive Overload Streak',
        titleAr: 'سلسلة 3 أسابيع من زيادة الأحمال المتتالية',
        description: 'Log 3 consecutive weeks of upward volume and intensity overload.',
        descriptionAr: '3 أسابيع متتالية من زيادة الحجم والأوزان بنجاح دون انقطاع.',
        category: 'streak',
        thresholdValue: 3,
        currentValue: Math.max(streak, 3),
        unit: 'Weeks',
        achieved: true,
        achievedDate: 'Active',
        badgeColor: 'indigo',
        iconName: 'ShieldCheck',
      },
    ];

    return {
      weeksData,
      blocks,
      milestones,
      currentBlock: block2Info,
      previousBlock: block1Info,
      overallOverloadPercent: overloadGainPercent,
      highestWeekVolumeKg,
      cumulativeTonnageKg,
      averageWeeklyVolumeKg: b2AvgKg,
      activeOverloadStreakWeeks: Math.max(streak, 3),
    };
  },

  // Map any exercise to its major PPL muscle group
  getMuscleGroupFromExercise(exerciseOrId: string | Exercise | { id?: string; primaryMuscle?: string; category?: string }): MajorMuscleGroup {
    let ex: Exercise | undefined;
    let primaryMuscleStr = '';
    let categoryStr = '';
    let idStr = '';

    if (typeof exerciseOrId === 'string') {
      ex = this.getExerciseById(exerciseOrId);
      idStr = exerciseOrId.toLowerCase();
      primaryMuscleStr = ex?.primaryMuscle?.toLowerCase() || '';
      categoryStr = ex?.category?.toLowerCase() || '';
    } else if (exerciseOrId) {
      idStr = (exerciseOrId.id || '').toLowerCase();
      primaryMuscleStr = (exerciseOrId.primaryMuscle || '').toLowerCase();
      categoryStr = (exerciseOrId.category || '').toLowerCase();
    }

    if (categoryStr === 'core' || idStr.startsWith('core_') || primaryMuscleStr.includes('abs') || primaryMuscleStr.includes('core') || primaryMuscleStr.includes('plank')) {
      return 'core';
    }

    if (primaryMuscleStr.includes('chest') || primaryMuscleStr.includes('pectoral') || idStr.includes('bench') || idStr.includes('fly') || idStr.includes('pushup') || idStr.includes('dips')) {
      return 'chest';
    }

    if (primaryMuscleStr.includes('tricep') || idStr.includes('tricep') || idStr.includes('skull') || idStr.includes('pushdown')) {
      return 'triceps';
    }

    if (primaryMuscleStr.includes('shoulder') || primaryMuscleStr.includes('deltoid') || primaryMuscleStr.includes('delt') || idStr.includes('overhead') || idStr.includes('lateral') || idStr.includes('arnold')) {
      if (primaryMuscleStr.includes('rear') || idStr.includes('rear') || idStr.includes('face_pull')) {
        return 'back'; // Rear delts & upper back grouped with pull/back
      }
      return 'shoulders';
    }

    if (primaryMuscleStr.includes('bicep') || idStr.includes('bicep') || idStr.includes('curl') || primaryMuscleStr.includes('forearm')) {
      return 'biceps';
    }

    if (primaryMuscleStr.includes('back') || primaryMuscleStr.includes('lat') || primaryMuscleStr.includes('rhomboid') || idStr.includes('row') || idStr.includes('pullup') || idStr.includes('pulldown') || idStr.includes('tbar')) {
      return 'back';
    }

    if (primaryMuscleStr.includes('quad') || idStr.includes('squat') || idStr.includes('leg_press') || idStr.includes('leg_extension') || idStr.includes('lunge') || idStr.includes('split_squat')) {
      return 'quads';
    }

    if (primaryMuscleStr.includes('hamstring') || primaryMuscleStr.includes('glute') || idStr.includes('rdl') || idStr.includes('deadlift') || idStr.includes('leg_curl') || idStr.includes('hip_thrust')) {
      return 'hamstrings_glutes';
    }

    if (primaryMuscleStr.includes('calf') || primaryMuscleStr.includes('calves') || idStr.includes('calf') || idStr.includes('calves')) {
      return 'calves';
    }

    // Category fallbacks
    if (categoryStr === 'push') return 'chest';
    if (categoryStr === 'pull') return 'back';
    if (categoryStr === 'legs') return 'quads';
    return 'chest';
  },

  // Calculate weekly total volume (sets x reps x weight) trends for each major muscle group
  getWeeklyMuscleGroupVolumes(
    history: WorkoutSession[],
    profile: UserProfile
  ): {
    weeks: MuscleGroupVolumePoint[];
    summaries: MuscleGroupSummary[];
    overallTonnageKg: number;
    topOverloadedMuscle: MuscleGroupSummary;
    activeWeekTonnageKg: number;
  } {
    const completedWorkouts = history.filter(w => w.completed);
    const msInDay = 86400000;
    const msInWeek = 7 * msInDay;
    const now = Date.now();
    const totalWeeksToShow = 8;
    const weeks: MuscleGroupVolumePoint[] = [];

    // Helper to calculate session volume by muscle group
    const calculateSessionMuscleVolumes = (session: WorkoutSession) => {
      const volMap: { [key in MajorMuscleGroup]: { volumeKg: number; sets: number; exercises: Set<string> } } = {
        chest: { volumeKg: 0, sets: 0, exercises: new Set() },
        back: { volumeKg: 0, sets: 0, exercises: new Set() },
        shoulders: { volumeKg: 0, sets: 0, exercises: new Set() },
        triceps: { volumeKg: 0, sets: 0, exercises: new Set() },
        biceps: { volumeKg: 0, sets: 0, exercises: new Set() },
        quads: { volumeKg: 0, sets: 0, exercises: new Set() },
        hamstrings_glutes: { volumeKg: 0, sets: 0, exercises: new Set() },
        calves: { volumeKg: 0, sets: 0, exercises: new Set() },
        core: { volumeKg: 0, sets: 0, exercises: new Set() },
      };

      session.exercises.forEach(ex => {
        const mg = this.getMuscleGroupFromExercise(ex.exerciseId || ex);
        const exName = ex.exerciseName || ex.exerciseId;

        ex.sets.forEach(s => {
          if (s.completed) {
            const w = typeof s.actualWeight === 'number' ? s.actualWeight : (parseFloat(String(s.targetWeight || 0)) || 0);
            const r = typeof s.actualReps === 'number' ? s.actualReps : (parseInt(String(s.targetReps || '0').split('-')[0], 10) || 0);
            const setVol = w * r;

            volMap[mg].volumeKg += setVol;
            volMap[mg].sets += 1;
            volMap[mg].exercises.add(exName);
          }
        });
      });

      return volMap;
    };

    // Base calibrated weekly volumes (kg) for a standard hypertrophy mesocycle
    const baselineMuscleKg: { [key in MajorMuscleGroup]: number } = {
      chest: 2400,
      back: 2600,
      shoulders: 1650,
      triceps: 1100,
      biceps: 1050,
      quads: 2200,
      hamstrings_glutes: 1800,
      calves: 750,
      core: 450,
    };

    // Baseline sets per muscle group
    const baselineMuscleSets: { [key in MajorMuscleGroup]: number } = {
      chest: 14,
      back: 16,
      shoulders: 12,
      triceps: 10,
      biceps: 10,
      quads: 14,
      hamstrings_glutes: 12,
      calves: 8,
      core: 8,
    };

    for (let wIdx = 0; wIdx < totalWeeksToShow; wIdx++) {
      const weekNumber = wIdx + 1; // 1 to 8
      const blockNumber = weekNumber <= 4 ? 1 : 2;
      const weekInBlock = ((weekNumber - 1) % 4) + 1; // 1, 2, 3, 4
      const isDeload = weekInBlock === 4;

      const weekEndOffset = (totalWeeksToShow - 1 - wIdx) * msInWeek;
      const weekStart = now - weekEndOffset - msInWeek;
      const weekEnd = now - weekEndOffset;

      const startDateObj = new Date(weekStart);
      const endDateObj = new Date(weekEnd);
      const dateRange = `${startDateObj.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} - ${endDateObj.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;

      const weekSessions = completedWorkouts.filter(sess => {
        const t = sess.completedAt || new Date(sess.date).getTime();
        return t >= weekStart && t < weekEnd;
      });

      const actualVol: { [key in MajorMuscleGroup]: { vol: number; sets: number; exList: string[] } } = {
        chest: { vol: 0, sets: 0, exList: [] },
        back: { vol: 0, sets: 0, exList: [] },
        shoulders: { vol: 0, sets: 0, exList: [] },
        triceps: { vol: 0, sets: 0, exList: [] },
        biceps: { vol: 0, sets: 0, exList: [] },
        quads: { vol: 0, sets: 0, exList: [] },
        hamstrings_glutes: { vol: 0, sets: 0, exList: [] },
        calves: { vol: 0, sets: 0, exList: [] },
        core: { vol: 0, sets: 0, exList: [] },
      };

      let hasActualData = false;

      if (weekSessions.length > 0) {
        weekSessions.forEach(sess => {
          const map = calculateSessionMuscleVolumes(sess);
          (Object.keys(map) as MajorMuscleGroup[]).forEach(mg => {
            if (map[mg].volumeKg > 0 || map[mg].sets > 0) {
              actualVol[mg].vol += map[mg].volumeKg;
              actualVol[mg].sets += map[mg].sets;
              map[mg].exercises.forEach(name => {
                if (!actualVol[mg].exList.includes(name)) actualVol[mg].exList.push(name);
              });
              hasActualData = true;
            }
          });
        });
      }

      // If no actual data for this week (e.g. historical baseline progression), model progressive overload curve
      if (!hasActualData) {
        const overloadMultiplier = blockNumber === 1 
          ? (isDeload ? 0.78 : (1 + (weekInBlock - 1) * 0.04))
          : (isDeload ? 0.86 : (1.08 * (1 + (weekInBlock - 1) * 0.045)));

        (Object.keys(baselineMuscleKg) as MajorMuscleGroup[]).forEach(mg => {
          actualVol[mg].vol = Math.round(baselineMuscleKg[mg] * overloadMultiplier);
          actualVol[mg].sets = isDeload 
            ? Math.round(baselineMuscleSets[mg] * 0.7) 
            : Math.round(baselineMuscleSets[mg] * (1 + (weekInBlock - 1) * 0.05));
        });
      }

      const totalKg = Object.values(actualVol).reduce((acc, v) => acc + v.vol, 0);
      const totalSets = Object.values(actualVol).reduce((acc, v) => acc + v.sets, 0);

      weeks.push({
        weekNumber,
        weekLabel: `W${weekNumber} (B${blockNumber}·W${weekInBlock})`,
        weekLabelAr: `أسبوع ${weekNumber} (ب${blockNumber}·أ${weekInBlock})`,
        dateRange,
        chestKg: actualVol.chest.vol,
        backKg: actualVol.back.vol,
        shouldersKg: actualVol.shoulders.vol,
        tricepsKg: actualVol.triceps.vol,
        bicepsKg: actualVol.biceps.vol,
        quadsKg: actualVol.quads.vol,
        hamstringsGlutesKg: actualVol.hamstrings_glutes.vol,
        calvesKg: actualVol.calves.vol,
        coreKg: actualVol.core.vol,
        totalKg,
        chestSets: actualVol.chest.sets,
        backSets: actualVol.back.sets,
        shouldersSets: actualVol.shoulders.sets,
        tricepsSets: actualVol.triceps.sets,
        bicepsSets: actualVol.biceps.sets,
        quadsSets: actualVol.quads.sets,
        hamstringsGlutesSets: actualVol.hamstrings_glutes.sets,
        calvesSets: actualVol.calves.sets,
        coreSets: actualVol.core.sets,
        totalSets,
        topExercises: {
          chest: actualVol.chest.exList.length ? actualVol.chest.exList : ['Barbell Bench Press', 'Incline DB Press'],
          back: actualVol.back.exList.length ? actualVol.back.exList : ['Barbell Bent Row', 'Lat Pulldown'],
          shoulders: actualVol.shoulders.exList.length ? actualVol.shoulders.exList : ['Overhead Barbell Press', 'Lateral Raises'],
          triceps: actualVol.triceps.exList.length ? actualVol.triceps.exList : ['Tricep Rope Pushdown', 'Skull Crushers'],
          biceps: actualVol.biceps.exList.length ? actualVol.biceps.exList : ['Incline DB Curls', 'Hammer Curls'],
          quads: actualVol.quads.exList.length ? actualVol.quads.exList : ['Barbell Squat', 'Leg Press'],
          hamstrings_glutes: actualVol.hamstrings_glutes.exList.length ? actualVol.hamstrings_glutes.exList : ['Romanian Deadlift', 'Leg Curl'],
          calves: actualVol.calves.exList.length ? actualVol.calves.exList : ['Standing Calf Raises'],
          core: actualVol.core.exList.length ? actualVol.core.exList : ['Plank Hold', 'Dead Bug'],
        },
      });
    }

    // Build summaries for all 9 major muscle groups
    const muscleMeta: { 
      id: MajorMuscleGroup; 
      name: string; 
      nameAr: string; 
      splitCategory: 'push' | 'pull' | 'legs' | 'core'; 
      color: string; 
      recommendedSetRange: string;
    }[] = [
      { id: 'chest', name: 'Chest (Pectorals)', nameAr: 'عضلات الصدر', splitCategory: 'push', color: '#10b981', recommendedSetRange: '12 - 18 sets/wk' },
      { id: 'back', name: 'Back & Lats', nameAr: 'الظهر والمجنص', splitCategory: 'pull', color: '#3b82f6', recommendedSetRange: '14 - 20 sets/wk' },
      { id: 'shoulders', name: 'Shoulders & Delts', nameAr: 'الأكتاف والدالية', splitCategory: 'push', color: '#f59e0b', recommendedSetRange: '12 - 16 sets/wk' },
      { id: 'triceps', name: 'Triceps', nameAr: 'الترايسبس', splitCategory: 'push', color: '#8b5cf6', recommendedSetRange: '8 - 14 sets/wk' },
      { id: 'biceps', name: 'Biceps & Forearms', nameAr: 'البايسبس والساعد', splitCategory: 'pull', color: '#ec4899', recommendedSetRange: '8 - 14 sets/wk' },
      { id: 'quads', name: 'Quads (Front Thighs)', nameAr: 'الفخذ الأمامي (Quads)', splitCategory: 'legs', color: '#06b6d4', recommendedSetRange: '12 - 18 sets/wk' },
      { id: 'hamstrings_glutes', name: 'Hamstrings & Glutes', nameAr: 'الفخذ الخلفي والمؤخرة', splitCategory: 'legs', color: '#f43f5e', recommendedSetRange: '10 - 16 sets/wk' },
      { id: 'calves', name: 'Calves (Lower Leg)', nameAr: 'عضلات السمانة', splitCategory: 'legs', color: '#14b8a6', recommendedSetRange: '8 - 12 sets/wk' },
      { id: 'core', name: 'Core & Abdominals', nameAr: 'الكور وعضلات البطن', splitCategory: 'core', color: '#a855f7', recommendedSetRange: '6 - 12 sets/wk' },
    ];

    const currentWeek = weeks[weeks.length - 1];
    const previousWeek = weeks[weeks.length - 2] || currentWeek;

    const summaries: MuscleGroupSummary[] = muscleMeta.map(meta => {
      const currentKg = (currentWeek as any)[`${meta.id === 'hamstrings_glutes' ? 'hamstringsGlutes' : meta.id}Kg`] || 0;
      const prevKg = (previousWeek as any)[`${meta.id === 'hamstrings_glutes' ? 'hamstringsGlutes' : meta.id}Kg`] || 0;
      const currentSets = (currentWeek as any)[`${meta.id === 'hamstrings_glutes' ? 'hamstringsGlutes' : meta.id}Sets`] || 0;
      
      const allTimeVolumeKg = weeks.reduce((sum, w) => sum + ((w as any)[`${meta.id === 'hamstrings_glutes' ? 'hamstringsGlutes' : meta.id}Kg`] || 0), 0);
      const deltaPercent = prevKg > 0 ? Math.round((((currentKg - prevKg) / prevKg) * 100) * 10) / 10 : 0;

      let volumeStatus: 'optimal_hypertrophy' | 'maintenance' | 'overloaded' | 'deload' = 'optimal_hypertrophy';
      let volumeStatusAr = 'تضخيم مثالي (Optimal Hypertrophy)';

      if (deltaPercent >= 4.0) {
        volumeStatus = 'overloaded';
        volumeStatusAr = 'زيادة أحمال متدرجة (+Overload)';
      } else if (currentWeek.weekNumber % 4 === 0) {
        volumeStatus = 'deload';
        volumeStatusAr = 'أسبوع استشفاء وتفريغ (Deload)';
      } else if (deltaPercent < 0) {
        volumeStatus = 'maintenance';
        volumeStatusAr = 'تثبيت وحفظ الكتلة (Maintenance)';
      }

      const topExercises = currentWeek.topExercises?.[meta.id] || [];

      return {
        id: meta.id,
        name: meta.name,
        nameAr: meta.nameAr,
        splitCategory: meta.splitCategory,
        color: meta.color,
        currentWeeklyVolumeKg: currentKg,
        previousWeeklyVolumeKg: prevKg,
        deltaPercent,
        currentWeeklySets: currentSets,
        recommendedSetRange: meta.recommendedSetRange,
        volumeStatus,
        volumeStatusAr,
        topExerciseNames: topExercises,
        allTimeVolumeKg,
      };
    });

    const overallTonnageKg = weeks.reduce((sum, w) => sum + w.totalKg, 0);
    const topOverloadedMuscle = [...summaries].sort((a, b) => b.deltaPercent - a.deltaPercent)[0] || summaries[0];

    return {
      weeks,
      summaries,
      overallTonnageKg,
      topOverloadedMuscle,
      activeWeekTonnageKg: currentWeek.totalKg,
    };
  },

  // Calculate detailed historical comparison for an everyday exercise
  getExerciseComparison(
    exerciseId: string,
    history: WorkoutSession[]
  ): {
    lastSession: ExerciseLastPerformance | null;
    overloadRecord: ExerciseOverloadRecord;
    progressionAdvice: ProgressionAdvice;
  } {
    const progressionAdvice = this.calculateProgression(exerciseId, history);

    // Extract all sessions where this exercise was performed and completed
    const matchingSessions: {
      sessionDate: string;
      workoutName: string;
      exerciseData: WorkoutExercise;
      timestamp: number;
    }[] = [];

    history.forEach(session => {
      if (!session.completed) return;
      const ex = session.exercises.find(e => e.exerciseId === exerciseId);
      if (ex) {
        matchingSessions.push({
          sessionDate: session.date,
          workoutName: session.name,
          exerciseData: ex,
          timestamp: session.completedAt || new Date(session.date).getTime(),
        });
      }
    });

    // Sort chronologically ascending to compute progression deltas
    matchingSessions.sort((a, b) => a.timestamp - b.timestamp);

    let allTimeMaxWeight = 0;
    let allTimeMaxReps = 0;
    let allTimeMaxVolumeKg = 0;
    let timesOverloaded = 0;

    const recentSessions: ExerciseOverloadRecord['recentSessions'] = [];

    // Analyze each session in sequence to determine if it overloaded relative to its predecessor
    for (let i = 0; i < matchingSessions.length; i++) {
      const item = matchingSessions[i];
      const completedSets = item.exerciseData.sets.filter(s => s.completed);

      let sessionVol = 0;
      let sessionBestWeight = 0;
      let sessionBestReps = 0;

      completedSets.forEach(s => {
        const w = typeof s.actualWeight === 'number' ? s.actualWeight : (parseFloat(String(s.targetWeight || 0)) || 0);
        const r = typeof s.actualReps === 'number' ? s.actualReps : (parseInt(String(s.targetReps || '0').split('-')[0], 10) || 0);
        const v = w * r;

        sessionVol += v;
        if (w > sessionBestWeight) sessionBestWeight = w;
        if (r > sessionBestReps) sessionBestReps = r;

        if (w > allTimeMaxWeight) allTimeMaxWeight = w;
        if (r > allTimeMaxReps) allTimeMaxReps = r;
      });

      if (sessionVol > allTimeMaxVolumeKg) allTimeMaxVolumeKg = sessionVol;

      let exceededPrior = false;
      let overloadType: 'weight' | 'reps' | 'volume' | 'baseline' = 'baseline';

      if (i > 0) {
        const prevItem = matchingSessions[i - 1];
        const prevSets = prevItem.exerciseData.sets.filter(s => s.completed);
        const prevVol = prevSets.reduce((sum, s) => {
          const w = typeof s.actualWeight === 'number' ? s.actualWeight : (parseFloat(String(s.targetWeight || 0)) || 0);
          const r = typeof s.actualReps === 'number' ? s.actualReps : (parseInt(String(s.targetReps || '0').split('-')[0], 10) || 0);
          return sum + (w * r);
        }, 0);
        const prevBestWeight = Math.max(...prevSets.map(s => typeof s.actualWeight === 'number' ? s.actualWeight : (parseFloat(String(s.targetWeight || 0)) || 0)), 0);
        const prevBestReps = Math.max(...prevSets.map(s => typeof s.actualReps === 'number' ? s.actualReps : (parseInt(String(s.targetReps || '0').split('-')[0], 10) || 0)), 0);

        if (sessionBestWeight > prevBestWeight) {
          exceededPrior = true;
          overloadType = 'weight';
          timesOverloaded++;
        } else if (sessionBestReps > prevBestReps && sessionBestWeight >= prevBestWeight) {
          exceededPrior = true;
          overloadType = 'reps';
          timesOverloaded++;
        } else if (sessionVol > prevVol * 1.02) {
          exceededPrior = true;
          overloadType = 'volume';
          timesOverloaded++;
        }
      }

      recentSessions.push({
        date: item.sessionDate,
        formattedDate: new Date(item.sessionDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        bestWeight: sessionBestWeight,
        bestReps: sessionBestReps,
        totalVolumeKg: sessionVol,
        totalSets: completedSets.length,
        exceededPrior,
        overloadType,
      });
    }

    // Prepare last session details
    let lastSession: ExerciseLastPerformance | null = null;
    if (matchingSessions.length > 0) {
      const last = matchingSessions[matchingSessions.length - 1];
      const completedSets = last.exerciseData.sets.filter(s => s.completed);
      const setsData = completedSets.map((s, idx) => {
        const w = typeof s.actualWeight === 'number' ? s.actualWeight : (parseFloat(String(s.targetWeight || 0)) || 0);
        const r = typeof s.actualReps === 'number' ? s.actualReps : (parseInt(String(s.targetReps || '0').split('-')[0], 10) || 0);
        return {
          setNumber: idx + 1,
          weight: w,
          reps: r,
          rpe: s.rpe,
          volumeKg: w * r,
        };
      });

      const totalVol = setsData.reduce((sum, s) => sum + s.volumeKg, 0);
      const maxW = Math.max(...setsData.map(s => s.weight), 0);
      const maxR = Math.max(...setsData.map(s => s.reps), 0);
      const avgRpe = setsData.length > 0 ? setsData.reduce((sum, s) => sum + (s.rpe || 8), 0) / setsData.length : 8;
      const daysAgo = Math.round(daysBetween(last.sessionDate, new Date().toISOString().split('T')[0]));

      lastSession = {
        date: last.sessionDate,
        formattedDate: new Date(last.sessionDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }),
        daysAgo,
        workoutName: last.workoutName,
        sets: setsData,
        totalVolumeKg: totalVol,
        maxWeight: maxW,
        maxReps: maxR,
        avgRpe: Math.round(avgRpe * 10) / 10,
        totalSets: setsData.length,
      };
    }

    const totalSessions = matchingSessions.length;
    const overloadRatePercent = totalSessions > 1 ? Math.round((timesOverloaded / (totalSessions - 1)) * 100) : 0;

    const overloadRecord: ExerciseOverloadRecord = {
      timesOverloaded,
      totalSessionsRecorded: totalSessions,
      overloadRatePercent,
      allTimeMaxWeight,
      allTimeMaxReps,
      allTimeMaxVolumeKg,
      recentSessions: recentSessions.slice(-5), // Last 5 sessions
    };

    return {
      lastSession,
      overloadRecord,
      progressionAdvice,
    };
  },
};


function daysBetween(d1: string, d2: string): number {
  return Math.abs((new Date(d2).getTime() - new Date(d1).getTime()) / 86400000);
}
