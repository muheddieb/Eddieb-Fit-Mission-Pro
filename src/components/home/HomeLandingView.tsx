import React, { useState, useMemo } from 'react';
import {
  Dumbbell,
  Utensils,
  Calendar,
  TrendingUp,
  BookOpen,
  Compass,
  Play,
  Flame,
  Zap,
  Target,
  HeartPulse,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  ShieldCheck,
  Activity,
  Layers,
  ChevronRight,
  ChevronLeft
} from 'lucide-react';
import { UserProfile, WorkoutSession, BodyMeasurement } from '../../types';
import { translations } from '../../i18n/translations';
import { PPLEngine } from '../../services/pplEngine';
import { StorageService } from '../../services/storage';
import { NavSection } from '../layout/Sidebar';

interface HomeLandingViewProps {
  profile: UserProfile;
  history: WorkoutSession[];
  activeWorkout: WorkoutSession | null;
  onStartWorkout: () => void;
  onStartSpecificWorkout: (session: WorkoutSession) => void;
  onNavigate: (section: NavSection) => void;
  onUpdateProfile: (profile: UserProfile) => void;
}

const MOTIVATIONAL_QUOTES = [
  {
    en: "Don't wait for motivation. Build discipline.",
    ar: "لا تنتظر الدافع. ابنِ الانضباط."
  },
  {
    en: "One workout at a time. Results follow consistency.",
    ar: "تمرين واحد تلو الآخر. النتائج تتبع الاستمرارية."
  },
  {
    en: "Your future self will thank you for today's sweat.",
    ar: "مستقبلك سيشكرك على عرق اليوم."
  },
  {
    en: "Discipline is choosing between what you want now and what you want most.",
    ar: "الانضباط هو الاختيار بين ما تريده الآن وما تريده بشدة."
  },
  {
    en: "Heavy iron builds unbreakable physical and mental strength.",
    ar: "الحديد الثقيل يبني قوة بدنية وذهنية لا تُكسر."
  }
];

const NUTRITION_TIPS = [
  {
    en: "Protein preserves your skeletal muscle mass while shedding body fat in a caloric deficit.",
    ar: "البروتين يحافظ على الكتلة العضلية أثناء خسارة الدهون في العجز السعري."
  },
  {
    en: "Hydration of 3.5L+ daily optimizes muscular contraction and recovery speed.",
    ar: "شرب 3.5 لتر ماء يومياً يحسن الانقباض العضلي وسرعة الاستشفاء."
  },
  {
    en: "Whole foods, lean proteins, and complex carbs fuel peak gym performance.",
    ar: "الأطعمة الكاملة والبروتينات الخالية من الدهون والكربوهيدرات المعقدة تمنحك طاقة قصوى في الجيم."
  }
];

const DID_YOU_KNOW_FACTS = [
  {
    en: "Progressive overload — gradually increasing weight or reps — is the absolute law of muscle hypertrophy.",
    ar: "الزيادة التدريجية للأحمال (زيادة الوزن أو التكرارات) هي القانون المطلق لبناء العضلات."
  },
  {
    en: "Deep sleep (REM & Slow Wave) is when growth hormone peaks and muscle tissue repairs.",
    ar: "النوم العميق هو الفترة التي يبلغ فيها هرمون النمو ذروته وتترمم فيها الأنسجة العضلية."
  },
  {
    en: "Controlled 3-second eccentric (lowering) phase increases mechanical tension and fat-loss calorie burn.",
    ar: "التحكم في النزول لمدة 3 ثوانٍ يزيد الشد الميكانيكي وحرق السعرات الحرارية."
  }
];

export const HomeLandingView: React.FC<HomeLandingViewProps> = ({
  profile,
  history,
  activeWorkout,
  onStartWorkout,
  onStartSpecificWorkout,
  onNavigate,
  onUpdateProfile,
}) => {
  const t = translations[profile.language];
  const isAr = profile.language === 'ar';

  // Select semi-random motivational quote and nutrition tip on load
  const randomQuote = useMemo(() => {
    const idx = Math.floor(Math.random() * MOTIVATIONAL_QUOTES.length);
    return MOTIVATIONAL_QUOTES[idx];
  }, []);

  const randomTip = useMemo(() => {
    const idx = Math.floor(Math.random() * NUTRITION_TIPS.length);
    return NUTRITION_TIPS[idx];
  }, []);

  const randomFact = useMemo(() => {
    const idx = Math.floor(Math.random() * DID_YOU_KNOW_FACTS.length);
    return DID_YOU_KNOW_FACTS[idx];
  }, []);

  // Today's scheduled workout preview
  const todaysWorkoutSession = useMemo(() => {
    return PPLEngine.buildDailyWorkout(profile, history);
  }, [profile, history]);

  // Completed workouts count & streak
  const completedCount = history.filter(w => w.completed).length;

  return (
    <div className="space-y-8 pb-16 max-w-7xl mx-auto" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Hero Section */}
      <div className="relative overflow-hidden rounded-3xl border border-border bg-gradient-to-br from-card via-card/90 to-primary/10 p-6 sm:p-10 lg:p-14 shadow-2xl">
        <div className="absolute top-0 right-0 -mt-12 -mr-12 h-64 w-64 rounded-full bg-primary/10 blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 -mb-12 -ml-12 h-64 w-64 rounded-full bg-emerald-500/10 blur-3xl pointer-events-none" />

        <div className="relative z-10 max-w-3xl space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-4 py-1.5 text-xs font-black text-primary tracking-wider uppercase">
            <Flame className="h-4 w-4 animate-bounce text-amber-400" />
            <span>{isAr ? 'منصة اللياقة والقوة الاحترافية' : 'Elite Fitness & Strength Platform'}</span>
          </div>

          <div className="space-y-3">
            <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black text-foreground tracking-tight leading-none">
              {isAr ? 'ابنِ قوةً لا تُكسر.' : 'BUILD A STRONGER YOU.'}
            </h1>
            <p className="text-sm sm:text-base text-muted-foreground max-w-xl leading-relaxed">
              {isAr
                ? 'تمارينك، تغذيتك، وبرنامجك التدريبي — مصممة خصيصاً للوصول إلى هدفك بكفاءة عالية وبدون تعقيد.'
                : 'Your workouts, nutrition and progress — engineered for elite fat loss and unstoppable strength.'}
            </p>
          </div>

          {/* Daily Rotating Motivational Banner */}
          <div className="rounded-2xl border border-primary/20 bg-card/80 backdrop-blur p-4 text-xs sm:text-sm font-semibold text-foreground flex items-center gap-3 shadow-sm">
            <Zap className="h-5 w-5 text-amber-400 shrink-0" />
            <span>"{isAr ? randomQuote.ar : randomQuote.en}"</span>
          </div>

          {/* Primary CTA */}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              id="btn-hero-start-today"
              onClick={onStartWorkout}
              className="flex items-center gap-3 rounded-2xl bg-primary px-8 py-4 text-sm sm:text-base font-black text-primary-foreground shadow-xl shadow-primary/30 hover:bg-primary/95 transition-all active:scale-95 group"
            >
              <Play className="h-5 w-5 fill-current group-hover:scale-110 transition-transform" />
              <span>{isAr ? "بدء تمرين اليوم ➔" : "START TODAY'S WORKOUT ➔"}</span>
            </button>

            <button
              id="btn-hero-weekly-schedule"
              onClick={() => onNavigate('weeklySchedule')}
              className="flex items-center gap-2 rounded-2xl border border-border bg-secondary/80 px-6 py-4 text-sm font-bold text-foreground hover:bg-secondary transition-colors"
            >
              <Calendar className="h-4 w-4 text-primary" />
              <span>{isAr ? 'جدول الأسبوع' : 'Weekly Schedule'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Quick Actions Grid */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base sm:text-lg font-black text-foreground">
            {isAr ? 'الوصول السريع' : 'Quick Actions'}
          </h2>
          <span className="text-xs text-muted-foreground font-mono">
            {isAr ? 'منصة متكاملة' : 'Pro Suite'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { id: 'workout' as NavSection, titleEn: "Today's Workout", titleAr: 'تمرين اليوم', icon: Dumbbell, color: 'bg-rose-500/10 text-rose-400 border-rose-500/30' },
            { id: 'nutrition' as NavSection, titleEn: 'Fat-Loss Meals', titleAr: 'الوجبات والتغذية', icon: Utensils, color: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' },
            { id: 'weeklySchedule' as NavSection, titleEn: 'Weekly Schedule', titleAr: 'الجدول الأسبوعي', icon: Calendar, color: 'bg-blue-500/10 text-blue-400 border-blue-500/30' },
            { id: 'progress' as NavSection, titleEn: 'Progress Metrics', titleAr: 'متابعة التقدم', icon: TrendingUp, color: 'bg-amber-500/10 text-amber-400 border-amber-500/30' },
            { id: 'exerciseLibrary' as NavSection, titleEn: 'Exercise Library', titleAr: 'مكتبة التمارين', icon: BookOpen, color: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30' },
            { id: 'guidance' as NavSection, titleEn: 'Plan Details', titleAr: 'تفاصيل الخطة', icon: Compass, color: 'bg-purple-500/10 text-purple-400 border-purple-500/30' },
          ].map(action => {
            const Icon = action.icon;
            return (
              <button
                key={action.id}
                id={`btn-quick-action-${action.id}`}
                onClick={() => onNavigate(action.id)}
                className="group flex flex-col items-center text-center rounded-2xl border border-border bg-card p-4 hover:border-primary/50 hover:bg-secondary/50 transition-all shadow-xs"
              >
                <div className={`flex h-12 w-12 items-center justify-center rounded-xl border mb-3 transition-transform group-hover:scale-110 ${action.color}`}>
                  <Icon className="h-6 w-6" />
                </div>
                <span className="text-xs font-bold text-foreground group-hover:text-primary transition-colors">
                  {isAr ? action.titleAr : action.titleEn}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Today's Workout Card Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-3xl border border-border bg-card p-6 sm:p-8 shadow-md flex flex-col justify-between space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="rounded-md bg-primary/20 px-2 py-0.5 text-[10px] font-black text-primary uppercase tracking-wider">
                  {isAr ? 'تمرين اليوم المبرمج' : "TODAY'S MISSION"}
                </span>
                <span className="text-xs text-muted-foreground font-mono">
                  {new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-US', { weekday: 'long', month: 'short', day: 'numeric' })}
                </span>
              </div>
              <h3 className="text-xl sm:text-2xl font-black text-foreground">
                {isAr && todaysWorkoutSession.nameAr ? todaysWorkoutSession.nameAr : todaysWorkoutSession.name}
              </h3>
            </div>
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary border border-primary/30">
              <Dumbbell className="h-6 w-6" />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-border bg-secondary/30 p-3">
              <div className="text-[10px] uppercase font-bold text-muted-foreground">{isAr ? 'التمارين' : 'Exercises'}</div>
              <div className="text-base font-black text-foreground font-mono mt-0.5">{todaysWorkoutSession.exercises.length}</div>
            </div>
            <div className="rounded-xl border border-border bg-secondary/30 p-3">
              <div className="text-[10px] uppercase font-bold text-muted-foreground">{isAr ? 'المدة التقريبية' : 'Duration'}</div>
              <div className="text-base font-black text-foreground font-mono mt-0.5">~{todaysWorkoutSession.durationMinutes || 45} min</div>
            </div>
            <div className="rounded-xl border border-border bg-secondary/30 p-3">
              <div className="text-[10px] uppercase font-bold text-muted-foreground">{isAr ? 'مستوى الصعوبة' : 'Difficulty'}</div>
              <div className="text-base font-black text-primary font-mono mt-0.5 capitalize">{todaysWorkoutSession.difficultyLevel || 'Standard'}</div>
            </div>
            <div className="rounded-xl border border-border bg-secondary/30 p-3">
              <div className="text-[10px] uppercase font-bold text-muted-foreground">{isAr ? 'السجلاّت المكتملة' : 'Completed'}</div>
              <div className="text-base font-black text-emerald-400 font-mono mt-0.5">{completedCount} Workouts</div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-border">
            <span className="text-xs text-muted-foreground">
              {isAr ? 'يحتوي على إحماء ذكي وبدائل آمنة للمفاصل.' : 'Includes smart warmup & joint-safe exercise alternatives.'}
            </span>
            <button
              id="btn-start-todays-session-card"
              onClick={onStartWorkout}
              className="flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-xs font-black text-primary-foreground shadow-md hover:bg-primary/90 transition-all"
            >
              <span>{isAr ? 'بدء التمرين الآن' : 'Start Workout'}</span>
              <ArrowRight className={`h-4 w-4 ${isAr ? 'rotate-180' : ''}`} />
            </button>
          </div>
        </div>

        {/* Progress Snapshot Card */}
        <div className="rounded-3xl border border-border bg-card p-6 shadow-md flex flex-col justify-between space-y-6">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <h3 className="text-sm font-black text-foreground flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-primary" />
              <span>{isAr ? 'ملخص تقدمك' : 'Your Progress'}</span>
            </h3>
            <button
              onClick={() => onNavigate('progress')}
              className="text-xs font-bold text-primary hover:underline"
            >
              {isAr ? 'عرض الكل ←' : 'View Full →'}
            </button>
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-xl border border-border bg-secondary/30 p-3">
              <span className="text-xs text-muted-foreground">{isAr ? 'الوزن الحالي' : 'Current Weight'}</span>
              <span className="text-base font-black text-foreground font-mono">{profile.currentWeightKg} kg</span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-border bg-secondary/30 p-3">
              <span className="text-xs text-muted-foreground">{isAr ? 'الهدف المطلوب' : 'Target Goal'}</span>
              <span className="text-base font-black text-emerald-400 font-mono">{profile.goalWeightKg || 80} kg</span>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-border bg-secondary/30 p-3">
              <span className="text-xs text-muted-foreground">{isAr ? 'التماارين المنجزة' : 'Workouts Logged'}</span>
              <span className="text-base font-black text-primary font-mono">{completedCount} Sessions</span>
            </div>
          </div>

          <div className="rounded-xl border border-primary/30 bg-primary/10 p-3 text-xs text-primary font-bold text-center">
            {isAr ? '🎯 استمر، أنت تسير على خطى ثابتة نحو هدفك!' : '🎯 Stay consistent! Every workout brings you closer to your goal.'}
          </div>
        </div>
      </div>

      {/* Motivational Gym Imagery Section (Strictly NO women/girls) */}
      <div className="relative overflow-hidden rounded-3xl border border-border bg-card shadow-xl">
        <div className="absolute inset-0 z-0">
          <img
            src="https://images.unsplash.com/photo-1534438327276-14e5300c3a48?w=1600&auto=format&fit=crop&q=80"
            alt="Gym Heavy Weights & Strength Training"
            className="h-full w-full object-cover object-center opacity-40 brightness-75 scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-card via-card/80 to-transparent" />
        </div>

        <div className="relative z-10 p-8 sm:p-12 lg:p-16 max-w-2xl space-y-4">
          <span className="rounded-lg bg-rose-600 px-3 py-1 text-[11px] font-black text-white uppercase tracking-wider">
            NO EXCUSES. JUST PROGRESS.
          </span>
          <h2 className="text-2xl sm:text-4xl font-black text-foreground">
            {isAr ? 'الحديد لا يُجامل أحداً. النتيجة تصنعها بنفسك.' : 'Heavy Iron Demands Respect and Relentless Discipline.'}
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
            {isAr
              ? 'كل مجموعة تدريبية، وكل وجبة غنية بالبروتين، وكل ليلة نوم عميق تترجم إلى تطور حقيقي في بنيتك القوية.'
              : 'Every working set, every high-protein meal, and every hour of recovery builds unbreakable physical strength.'}
          </p>
        </div>
      </div>

      {/* Nutrition & Did You Know Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Nutrition Tip Card */}
        <div className="rounded-3xl border border-border bg-card p-6 sm:p-8 shadow-md flex flex-col justify-between space-y-5">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <Utensils className="h-5 w-5 text-emerald-400" />
              <h3 className="text-sm font-black text-foreground">
                {isAr ? 'نصيحة التغذية اليومية' : 'Daily Nutrition Tip'}
              </h3>
            </div>
            <span className="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
              Fat Loss & Muscle
            </span>
          </div>

          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
            "{isAr ? randomTip.ar : randomTip.en}"
          </p>

          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-muted-foreground">Target: {profile.dailyProteinTargetGrams}g Protein</span>
            <button
              onClick={() => onNavigate('nutrition')}
              className="flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
            >
              <span>{isAr ? 'استكشاف وجبات التنشيف ←' : 'Explore Fat-Loss Meals →'}</span>
            </button>
          </div>
        </div>

        {/* Did You Know Card */}
        <div className="rounded-3xl border border-border bg-card p-6 sm:p-8 shadow-md flex flex-col justify-between space-y-5">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-amber-400" />
              <h3 className="text-sm font-black text-foreground">
                {isAr ? 'هل تعلم؟ (علوم اللياقة)' : 'Did You Know? 💡'}
              </h3>
            </div>
            <span className="text-[10px] font-mono text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/20">
              Science
            </span>
          </div>

          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
            "{isAr ? randomFact.ar : randomFact.en}"
          </p>

          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-muted-foreground">{isAr ? 'أسرار المحترفين' : 'Pro Athlete Insight'}</span>
            <button
              onClick={() => onNavigate('guidance')}
              className="flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
            >
              <span>{isAr ? 'قراءة تفاصيل الخطة ←' : 'Read Plan Guidance →'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Final CTA Footer Card */}
      <div className="rounded-3xl border border-primary/40 bg-gradient-to-r from-primary/10 via-card to-primary/5 p-8 sm:p-10 text-center space-y-4 shadow-xl">
        <h3 className="text-xl sm:text-2xl font-black text-foreground">
          {isAr ? 'جاهز لتحقيق أهدافك التدريبية اليوم؟' : 'Ready to Crush Your Workout Today?'}
        </h3>
        <p className="text-xs sm:text-sm text-muted-foreground max-w-lg mx-auto">
          {isAr ? 'خطة تدريبك ووجباتك جاهزة بالكامل في انتظارك.' : 'Your customized strength and fat-loss mission awaits.'}
        </p>
        <button
          onClick={onStartWorkout}
          className="rounded-2xl bg-primary px-8 py-3.5 text-xs sm:text-sm font-black text-primary-foreground shadow-lg hover:bg-primary/95 transition-all active:scale-95 inline-flex items-center gap-2"
        >
          <span>{isAr ? 'بدء التمرين الآن ➔' : 'START WORKOUT NOW ➔'}</span>
        </button>
      </div>
    </div>
  );
};
