import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

// Use a direct static check against import.meta.env.VITE_APP_MODE so Vite/Rollup
// dead-code eliminates the inactive app bundle in each target build.
const isLearnerTarget = import.meta.env.VITE_APP_MODE === 'learner';

if (typeof document !== 'undefined') {
  document.title = isLearnerTarget ? 'OER QB | Learners' : 'OER QB | Educators';
}

const RootApp = isLearnerTarget
  ? lazy(() => import('@/learner/LearnerApp').then((mod) => ({ default: mod.LearnerApp })))
  : lazy(() => import('@/EducatorApp').then((mod) => ({ default: mod.EducatorApp })));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[var(--bg-primary)] text-sm text-[var(--text-secondary)]">
          Loading...
        </div>
      }
    >
      <RootApp />
    </Suspense>
  </StrictMode>,
);
