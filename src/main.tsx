import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { isLearnerMode } from '@/config/appMode';
import './index.css';

const learnerMode = isLearnerMode();

if (typeof document !== 'undefined') {
  document.title = learnerMode ? 'OER QB | Learners' : 'OER QB | Educators';
}

const EducatorApp = lazy(() =>
  import('@/App').then((mod) => ({ default: mod.App })),
);
const LearnerApp = lazy(() =>
  import('@/learner/LearnerApp').then((mod) => ({ default: mod.LearnerApp })),
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[var(--bg-primary)] text-sm text-[var(--text-secondary)]">
          Loading...
        </div>
      }
    >
      {learnerMode ? <LearnerApp /> : <EducatorApp />}
    </Suspense>
  </StrictMode>,
);
