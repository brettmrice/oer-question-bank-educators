import { cn } from '@/lib/utils';

interface QuizActiveMorphIconProps {
  isActive: boolean;
  className?: string;
}

export function QuizActiveMorphIcon({ isActive, className }: QuizActiveMorphIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-morph-state={isActive ? 'chevrons' : 'sliders'}
      className={cn('quiz-morph-icon h-4 w-4 shrink-0 overflow-visible', className)}
    >
      <line className="quiz-morph-top-left" x1="3" y1="4" x2="10" y2="4" />
      <line className="quiz-morph-top-right" x1="14" y1="4" x2="21" y2="4" />
      <line className="quiz-morph-mid-left" x1="3" y1="12" x2="8" y2="12" />
      <line className="quiz-morph-mid-right" x1="12" y1="12" x2="21" y2="12" />
      <line className="quiz-morph-bottom-left" x1="3" y1="20" x2="12" y2="20" />
      <line className="quiz-morph-bottom-right" x1="16" y1="20" x2="21" y2="20" />
      <line className="quiz-morph-tick-top" x1="14" y1="2" x2="14" y2="6" />
      <line className="quiz-morph-tick-mid" x1="8" y1="10" x2="8" y2="14" />
      <line className="quiz-morph-tick-bottom" x1="16" y1="18" x2="16" y2="22" />
    </svg>
  );
}
