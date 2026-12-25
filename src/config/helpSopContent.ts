export type EducatorHelpContextId =
  | 'educator-explore'
  | 'educator-search'
  | 'educator-my-quizzes'
  | 'educator-prebuilts'
  | 'educator-exam-preview'
  | 'educator-courses-mine'
  | 'educator-courses-prebuilts'
  | 'educator-sync';

export type LearnerHelpContextId =
  | 'learner-assessments-prebuilts'
  | 'learner-assessments-custom'
  | 'learner-exam-runner'
  | 'learner-history'
  | 'learner-stats'
  | 'learner-courses-mine'
  | 'learner-courses-prebuilts'
  | 'learner-sync';

export type HelpContextId = EducatorHelpContextId | LearnerHelpContextId;

export type HelpSopIconName =
  | 'book'
  | 'search'
  | 'clipboard'
  | 'layers'
  | 'play'
  | 'graduation'
  | 'hardDrive'
  | 'history'
  | 'stats'
  | 'sparkles';

export interface HelpSopStep {
  title?: string;
  text: string;
  selector?: string;
}

export interface HelpSopItem {
  id: HelpContextId;
  title: string;
  summary: string;
  iconName: HelpSopIconName;
  steps: HelpSopStep[];
  tip?: string;
  keywords: string[];
}

export const EDUCATOR_HELP_SOPS: ReadonlyArray<HelpSopItem> = [
  {
    id: 'educator-explore',
    title: 'Explore Bank & Filters',
    summary: 'Browse questions by discipline, topic path, Bloom level, difficulty, and item performance.',
    iconName: 'book',
    steps: [
      {
        title: 'Filter by discipline & topic',
        text: 'Choose one or more disciplines or expand topic paths in the left Explore sidebar.',
        selector: '[data-tour-id="filter-sidebar"]',
      },
      {
        title: 'Refine your results',
        text: 'Narrow questions with Bloom level, difficulty, personal marks (good/bad/notes), or psychometric benchmark filters.',
        selector: '[data-tour-id="filter-sidebar"]',
      },
      {
        title: 'Switch to Search anytime',
        text: 'Toggle to Search mode for exact keywords or on-device AI semantic matching across topic shards.',
        selector: '[data-tour-id="filter-mode-toggle"], [data-tour-id="filter-sidebar"]',
      },
      {
        title: 'Build or jump to Courses',
        text: 'Add items directly into your Quiz Builder on the right, or switch between Explore and Courses in the top bar.',
        selector: '[data-tour-id="quiz-builder-sidebar"], [data-tour-id="header-nav-tabs"]',
      },
    ],
    tip: 'Click the question count summary card at the top of the list to review or clear active topic filters.',
    keywords: ['explore', 'browse', 'filter', 'topic', 'discipline', 'bloom', 'difficulty', 'marks', 'errata', 'remix', 'psychometric'],
  },
  {
    id: 'educator-search',
    title: 'Keyword & AI Semantic Search',
    summary: 'Find exact terms quickly or run on-device AI semantic matching across loaded topic shards.',
    iconName: 'search',
    steps: [
      {
        title: 'Enter Search mode',
        text: 'Switch the left sidebar toggle to Search mode.',
        selector: '[data-tour-id="filter-mode-toggle"], [data-tour-id="filter-sidebar"]',
      },
      {
        title: 'Run keyword or semantic search',
        text: 'Type keywords for instant fuzzy matching, or submit a natural-language prompt for on-device AI semantic matching.',
        selector: '[data-tour-id="filter-sidebar"]',
      },
      {
        title: 'Send matches to a quiz',
        text: 'Add matching questions straight into your active quiz from the card controls.',
        selector: '[data-tour-id="quiz-builder-sidebar"]',
      },
    ],
    tip: 'Semantic search runs locally in your browser via WebAssembly — your prompts stay on your device.',
    keywords: ['search', 'keyword', 'fuzzy', 'semantic', 'ai', 'prompt', 'history', 'shard', 'wasm'],
  },
  {
    id: 'educator-my-quizzes',
    title: 'Quiz Builder — My Quizzes',
    summary: 'Assemble custom assessments with sections, pooled groups, drag-and-drop ordering, and exports.',
    iconName: 'clipboard',
    steps: [
      {
        title: 'Select or create a quiz',
        text: 'Switch the right Quiz Builder panel to My Quizzes and create a new quiz or select an existing one.',
        selector: '[data-tour-id="quiz-builder-sidebar"]',
      },
      {
        title: 'Add & organize questions',
        text: 'Add questions from the bank into sections or randomized pool groups, and drag items to reorder them.',
        selector: '[data-tour-id="quiz-builder-sidebar"]',
      },
      {
        title: 'Export in LMS or print formats',
        text: 'Open the Export tab to download Word (.docx), QTI, D2L Brightspace, Aiken, or portable JSON backups.',
        selector: '[data-tour-id="quiz-builder-sidebar"]',
      },
      {
        title: 'Back up or sync across devices',
        text: 'Click Local Only / GitHub in the header to back up your quizzes or enable cloud sync.',
        selector: '[data-tour-id="header-account"]',
      },
    ],
    tip: 'Use pool groups to draw a random subset of questions per delivery while keeping blueprint balance.',
    keywords: ['quiz', 'builder', 'my quizzes', 'section', 'group', 'pool', 'drag', 'reorder', 'export', 'docx', 'qti', 'd2l', 'aiken', 'json'],
  },
  {
    id: 'educator-prebuilts',
    title: 'Quiz Builder — Pre-Built Quizzes',
    summary: 'Explore curated certification blueprint exams, inspect topic weights, and clone to customize.',
    iconName: 'layers',
    steps: [
      {
        title: 'Browse pre-built blueprints',
        text: 'Select a certification or topic blueprint in the Pre-Builts tab to review question counts and weights.',
        selector: '[data-tour-id="quiz-builder-sidebar"]',
      },
      {
        title: 'Clone or preview',
        text: 'Clone any pre-built quiz into My Quizzes to customize it, or launch a Practice / Adaptive preview.',
        selector: '[data-tour-id="quiz-builder-sidebar"]',
      },
      {
        title: 'Return to help anytime',
        text: 'Click OER Question Bank (?) in the top bar whenever you want to reopen these instructions.',
        selector: '[data-tour-id="header-about"]',
      },
    ],
    tip: 'You can also share pre-built quizzes or export adaptive blueprint configurations straight from the panel.',
    keywords: ['prebuilt', 'pre-built', 'blueprint', 'certification', 'clone', 'preview', 'weights', 'share'],
  },
  {
    id: 'educator-exam-preview',
    title: 'Practice & Adaptive Exam Preview',
    summary: 'Experience student Tutor/Exam delivery and Computerized Adaptive Testing (CAT) firsthand.',
    iconName: 'play',
    steps: [
      {
        title: 'Preview the learner interface',
        text: 'Answer items using the exact delivery experience learners see, toggling flags or reading rationales in Tutor mode.',
      },
      {
        title: 'Check adaptive progression',
        text: 'In Adaptive (CAT) preview, item difficulty adjusts dynamically based on your responses.',
      },
      {
        title: 'Review & return',
        text: 'Finish or exit the preview to inspect the score report, then return to your Educator workspace.',
        selector: '[data-tour-id="header-nav-tabs"]',
      },
    ],
    tip: 'Preview runs never mix into student roster scores or gradebooks.',
    keywords: ['practice', 'adaptive', 'cat', 'preview', 'exam', 'tutor', 'score report', 'rationale'],
  },
  {
    id: 'educator-courses-mine',
    title: 'Courses — My Courses & Roster',
    summary: 'Manage linked courses, invite codes, assignments, shared attempts, and gradebook exports.',
    iconName: 'graduation',
    steps: [
      {
        title: 'Sign in with GitHub',
        text: 'Connect your GitHub account (with an institutional email) to manage live courses and rosters.',
        selector: '[data-tour-id="header-account"]',
      },
      {
        title: 'Create courses & invite learners',
        text: 'Create a course, generate or revoke invite emails/codes, and assign quizzes with optional due dates.',
        selector: '[data-tour-id="educator-courses-root"]',
      },
      {
        title: 'Review attempts & export grades',
        text: 'Inspect shared learner attempts and item benchmarks, then export Canvas or D2L gradebook CSV files.',
        selector: '[data-tour-id="educator-courses-root"]',
      },
    ],
    tip: 'Choose between Best, Latest, or Average score aggregation before exporting your gradebook CSV.',
    keywords: ['courses', 'my courses', 'roster', 'invite', 'assign', 'assignment', 'shared', 'gradebook', 'canvas', 'd2l', 'csv'],
  },
  {
    id: 'educator-courses-prebuilts',
    title: 'Courses — Pre-Built Courses',
    summary: 'Browse structured course tracks, preview module nodes, and assign ready-made assessments.',
    iconName: 'layers',
    steps: [
      {
        title: 'Inspect structured modules',
        text: 'Select a pre-built course track to view its modules, prerequisites, and assessment nodes.',
        selector: '[data-tour-id="educator-courses-root"]',
      },
      {
        title: 'Preview & assign nodes',
        text: 'Launch a quick adaptive preview of any node, then assign selected assessments into one of your active courses.',
        selector: '[data-tour-id="educator-courses-root"]',
      },
      {
        title: 'Switch back to Explore',
        text: 'Use the top navigation switcher to return to the Question Bank anytime.',
        selector: '[data-tour-id="header-nav-tabs"]',
      },
    ],
    tip: 'Pre-built courses align cleanly with certification blueprints and save setup time each term.',
    keywords: ['courses', 'prebuilt', 'pre-built courses', 'module', 'node', 'assign', 'track'],
  },
  {
    id: 'educator-sync',
    title: 'Local-First Privacy, Backups & GitHub Sync',
    summary: 'Keep quizzes and marks private in your browser, back up to JSON, or sync with GitHub.',
    iconName: 'hardDrive',
    steps: [
      {
        title: 'Local browser storage',
        text: 'Your quizzes, marks, and notes stay strictly in this browser’s IndexedDB by default.',
        selector: '[data-tour-id="header-account"]',
      },
      {
        title: 'JSON backup or GitHub sync',
        text: 'Click Local Only to download a portable JSON backup or sign in with GitHub to sync via private Gists.',
        selector: '[data-tour-id="header-account"]',
      },
      {
        title: 'Optional usage study',
        text: 'Toggle the anonymous usage study anytime from the header Settings control.',
        selector: '[data-tour-id="header-settings"]',
      },
    ],
    tip: 'Contributor GitHub access also unlocks in-app errata reports, variant submissions, and feedback.',
    keywords: ['local', 'privacy', 'indexeddb', 'backup', 'json', 'restore', 'github', 'gist', 'sync', 'shared device'],
  },
];

export const LEARNER_HELP_SOPS: ReadonlyArray<HelpSopItem> = [
  {
    id: 'learner-assessments-prebuilts',
    title: 'Assessments — Pre-Built Certification Exams',
    summary: 'Launch certification-aligned adaptive exams with customizable topic weights and lengths.',
    iconName: 'layers',
    steps: [
      {
        title: 'Pick a track & certification',
        text: 'Select a track section (Generalist, Scientist, Specialist, or Qualification) and certification blueprint.',
        selector: '[data-tour-id="learner-assessments-config"]',
      },
      {
        title: 'Customize topic weights',
        text: 'Toggle off any topics you want to exclude — remaining topic weights rebalance automatically.',
        selector: '[data-tour-id="learner-assessments-config"]',
      },
      {
        title: 'Choose length & mode',
        text: 'Pick 25, 50, 75, 100, or Endless mode, choose Tutor (instant rationales) or Exam mode, and start.',
        selector: '[data-tour-id="learner-assessments-config"]',
      },
      {
        title: 'Navigate your study portal',
        text: 'Use the bottom dock to jump between Assessments, History, Statistics, and Courses anytime.',
        selector: '[data-tour-id="learner-bottom-nav"]',
      },
    ],
    tip: 'Your selected blueprint and weights persist during your session so you can launch follow-up rounds quickly.',
    keywords: ['assessments', 'prebuilt', 'pre-built', 'certification', 'adaptive', 'cat', 'weights', 'endless', 'tutor', 'exam'],
  },
  {
    id: 'learner-assessments-custom',
    title: 'Assessments — Custom Build',
    summary: 'Build tailored practice sets by topic, semantic search, difficulty, and missed/unseen status.',
    iconName: 'sparkles',
    steps: [
      {
        title: 'Switch to Custom Build',
        text: 'Use the top toggle inside Assessments to switch between Pre-Builts and Custom Build.',
        selector: '[data-tour-id="learner-assessments-toggle"]',
      },
      {
        title: 'Select topics & filters',
        text: 'Pick disciplines/topics or run an AI semantic search, then filter by unseen, missed, or difficulty.',
        selector: '[data-tour-id="learner-assessments-config"]',
      },
      {
        title: 'Configure & launch',
        text: 'Combine question groups, choose Tutor or Exam delivery, and start your tailored practice set.',
        selector: '[data-tour-id="learner-assessments-config"]',
      },
    ],
    tip: 'Combine multiple topic groups to simulate a mixed practical or midterm review.',
    keywords: ['custom', 'build', 'semantic', 'search', 'filter', 'unseen', 'missed', 'bookmark', 'group', 'practice'],
  },
  {
    id: 'learner-exam-runner',
    title: 'Taking & Reviewing an Exam',
    summary: 'Navigate questions, flag items, read rationales, and pause/resume safely.',
    iconName: 'play',
    steps: [
      {
        title: 'Select & submit answers',
        text: 'Choose an answer choice and submit to record your response and update your mastery stats.',
      },
      {
        title: 'Read rationales & hints',
        text: 'In Tutor mode, review the detailed rationale immediately; in Exam mode, rationales unlock after finishing.',
      },
      {
        title: 'Pause & resume safely',
        text: 'Bookmark tough items or pause anytime — in-progress attempts save automatically to resume from History.',
      },
    ],
    tip: 'For assigned educator exams, feedback visibility may follow your instructor’s due-date policy.',
    keywords: ['exam', 'runner', 'tutor', 'flag', 'bookmark', 'rationale', 'pause', 'resume', 'submit', 'hint'],
  },
  {
    id: 'learner-history',
    title: 'Attempt History',
    summary: 'Resume unfinished sessions, review rationales, retake missed items, or share with a course.',
    iconName: 'history',
    steps: [
      {
        title: 'Filter attempt tabs',
        text: 'Switch between In Progress, Complete, Archived, and Shared tabs to find past sessions.',
        selector: '[data-tour-id="learner-history-tabs"]',
      },
      {
        title: 'Resume, review, or retake',
        text: 'Resume unfinished exams, review completed rationales, or click Retake (Missed Only) for targeted practice.',
        selector: '[data-tour-id="learner-history-tabs"]',
      },
      {
        title: 'Share with a course',
        text: 'When enrolled in an educator course, share selected completed attempts directly with your instructor.',
        selector: '[data-tour-id="learner-bottom-nav"]',
      },
    ],
    tip: 'Archive older practice attempts to keep your Complete tab uncluttered without deleting your stats.',
    keywords: ['history', 'attempts', 'in progress', 'complete', 'archived', 'shared', 'resume', 'review', 'retake', 'missed'],
  },
  {
    id: 'learner-stats',
    title: 'Statistics & Global Benchmarks',
    summary: 'Track daily goals, mastery by discipline, weak-topic hotspots, and peer comparisons.',
    iconName: 'stats',
    steps: [
      {
        title: 'Track daily goals & mastery',
        text: 'Monitor your daily question goal, streak, and discipline-level accuracy at the top of Statistics.',
        selector: '[data-tour-id="learner-stats-root"]',
      },
      {
        title: 'Practice weak topics',
        text: 'Filter by date or assessment kind and click any weak topic to immediately launch targeted practice.',
        selector: '[data-tour-id="learner-stats-root"]',
      },
      {
        title: 'Export your transcript',
        text: 'Download a CSV transcript or print your progress summary anytime.',
        selector: '[data-tour-id="learner-stats-root"]',
      },
    ],
    tip: 'Opting into Anonymous Global Benchmarks lets you compare item difficulty against peers.',
    keywords: ['stats', 'statistics', 'benchmarks', 'mastery', 'daily goal', 'weak topic', 'csv', 'print', 'transcript', 'hotspot'],
  },
  {
    id: 'learner-courses-mine',
    title: 'Courses — My Courses & Assignments',
    summary: 'Join an educator’s course via invite code, complete assignments, and manage shared attempts.',
    iconName: 'graduation',
    steps: [
      {
        title: 'Sign in with GitHub',
        text: 'Connect your GitHub account (using your institutional email if required by your instructor).',
        selector: '[data-tour-id="header-account"]',
      },
      {
        title: 'Join with an invite code',
        text: 'Enter your educator’s invite code in My Courses to preview and enroll in the course.',
        selector: '[data-tour-id="learner-courses-root"]',
      },
      {
        title: 'Complete & manage assignments',
        text: 'Launch assigned quizzes from the course card, watch due dates, and manage any shared attempt records.',
        selector: '[data-tour-id="learner-courses-root"]',
      },
    ],
    tip: 'Unlinking from a course lets you choose whether to keep or revoke previously shared attempt records.',
    keywords: ['courses', 'my courses', 'invite code', 'join', 'assignment', 'due date', 'instructor', 'shared', 'unlink'],
  },
  {
    id: 'learner-courses-prebuilts',
    title: 'Courses — Pre-Built Courses',
    summary: 'Follow self-paced structured study tracks with built-in progress milestones.',
    iconName: 'book',
    steps: [
      {
        title: 'Browse study tracks',
        text: 'Open any pre-built certification study track — no GitHub account required to join.',
        selector: '[data-tour-id="learner-courses-root"]',
      },
      {
        title: 'Work through module nodes',
        text: 'Launch assessment nodes in sequence or jump straight to the topics you need most.',
        selector: '[data-tour-id="learner-courses-root"]',
      },
      {
        title: 'Return to help anytime',
        text: 'Click OER Question Bank (?) in the top bar anytime for view-specific guidance.',
        selector: '[data-tour-id="header-about"]',
      },
    ],
    tip: 'Pre-built course progress is saved locally and syncs automatically if you sign in with GitHub.',
    keywords: ['courses', 'prebuilt', 'pre-built courses', 'self-paced', 'track', 'module', 'milestone', 'progress'],
  },
  {
    id: 'learner-sync',
    title: 'Local-First Privacy, JSON Backup & GitHub Sync',
    summary: 'Understand browser storage, back up your progress as JSON, or sync across devices.',
    iconName: 'hardDrive',
    steps: [
      {
        title: 'Private local storage',
        text: 'No account is needed — attempts, mastery, and bookmarks stay private in this browser’s IndexedDB.',
        selector: '[data-tour-id="header-account"]',
      },
      {
        title: 'JSON backup or GitHub sync',
        text: 'Click Local Only to export/import a portable JSON backup, or sign in with GitHub to sync across devices.',
        selector: '[data-tour-id="header-account"]',
      },
      {
        title: 'Usage study & benchmarks',
        text: 'Manage Anonymous Global Benchmarks and the Usage Study anytime from the header Settings toggle.',
        selector: '[data-tour-id="header-settings"]',
      },
    ],
    tip: 'You can toggle Anonymous Global Benchmarks and the Usage Study anytime from your profile or Settings.',
    keywords: ['local', 'privacy', 'indexeddb', 'backup', 'json', 'import', 'export', 'github', 'sync', 'shared device', 'benchmarks'],
  },
];

export function getHelpSopsForMode(appMode: 'educator' | 'learner'): ReadonlyArray<HelpSopItem> {
  return appMode === 'educator' ? EDUCATOR_HELP_SOPS : LEARNER_HELP_SOPS;
}
