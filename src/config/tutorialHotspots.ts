export type TutorialHotspotPlacement =
  | 'top-right'
  | 'top-left'
  | 'inset-top-right'
  | 'inset-top-left'
  | 'inset-left'
  | 'inset-right'
  | 'bottom-center'
  | 'right'
  | 'left';

export interface TutorialHotspotDefinition {
  id: string;
  selector: string;
  title: string;
  description: string;
  tip?: string;
  placement?: TutorialHotspotPlacement;
}

const SHARED_HEADER_HOTSPOTS: ReadonlyArray<TutorialHotspotDefinition> = [
  {
    id: 'header-account',
    selector: '[data-tour-id="header-account"]',
    title: 'Local Storage & GitHub Sync',
    description:
      'Manage local backups (JSON export/import) or connect GitHub for cross-device sync',
    placement: 'top-right',
  },
  {
    id: 'header-settings',
    selector: '[data-tour-id="header-settings"]',
    title: 'Usage Study & Settings',
    description:
      'Opt in or out of anonymous usage telemetry to help improve the question bank and app workflows',
    placement: 'top-right',
  },
];

export const EDUCATOR_TUTORIAL_HOTSPOTS: ReadonlyArray<TutorialHotspotDefinition> = [
  ...SHARED_HEADER_HOTSPOTS,
  {
    id: 'header-nav-tabs',
    selector: '[data-tour-id="header-nav-tabs"]',
    title: 'Explore vs. Courses',
    description:
      'Switch between browsing/building quizzes in the Question Bank and managing your Courses & Roster',
    placement: 'top-right',
  },
  {
    id: 'database-summary-card',
    selector: '[data-tour-id="database-summary-card"]',
    title: 'Question Bank Database',
    description:
      'Shows the full OER database composition: the total public-domain questions stored across laboratory science disciplines, how many are currently Loaded in your in-browser, and how many are Selected by your active filters',
    tip: 'Use the « button on the left of this card to collapse or reopen the sidebar for more reading space',
    placement: 'inset-top-right',
  },
  {
    id: 'filter-tab-explore',
    selector: '[data-tour-id="filter-tab-explore"]',
    title: 'Mode | Explore',
    description:
      'Browse the question bank hierarchically by certification track, discipline, and topic outline without entering a search query',
    placement: 'inset-top-right',
  },
  {
    id: 'filter-tab-search',
    selector: '[data-tour-id="filter-tab-search"]',
    title: 'Mode | Search',
    description:
      'Find specific questions using instant keyword search or on-device AI semantic matching across the question bank database',
    placement: 'inset-top-right',
  },
  {
    id: 'filter-certification',
    selector: '[data-tour-id="filter-certification"]',
    title: 'Filter | Certification',
    description: 'Filter questions mapped to a specific certification track',
    placement: 'inset-top-right',
  },
  {
    id: 'filter-question-bank',
    selector: '[data-tour-id="filter-question-bank"]',
    title: 'Filter | Discipline Topics',
    description:
      'Expand disciplines and nested topics to further narrow down your question list',
    placement: 'inset-top-right',
  },
  {
    id: 'quiz-tab-my-quizzes',
    selector: '[data-tour-id="quiz-tab-my-quizzes"]',
    title: 'My Quizzes',
    description:
      'Switch to your personal quizzes stored privately in your browser (or synced to GitHub when signed in)',
    placement: 'inset-top-left',
  },
  {
    id: 'quiz-tab-prebuilts',
    selector: '[data-tour-id="quiz-tab-prebuilts"]',
    title: 'Pre-Built Quizzes',
    description:
      'Browse curated certification blueprint exams and topic quizzes that can be cloned into My Quizzes for editing',
    placement: 'inset-top-right',
  },
  {
    id: 'quiz-prebuilts-list',
    selector: '[data-tour-id="quiz-prebuilts-list"]',
    title: 'Pre-Built Catalog',
    description:
      'Filter by keyword or certification track, then click any pre-built quiz to inspect its questions, preview, export, or clone into My Quizzes',
    placement: 'bottom-center',
  },
  {
    id: 'quiz-my-list',
    selector: '[data-tour-id="quiz-my-list"]',
    title: 'Your Quizzes List',
    description:
      'Click any quiz to make it active, sort by name, question count, or date, or open Manage to organize sections, randomized pool groups, and exports',
    tip: 'Use pool groups to draw randomized subsets while preserving blueprint balance',
    placement: 'bottom-center',
  },
  {
    id: 'quiz-new-button',
    selector: '[data-tour-id="quiz-new-button"]',
    title: 'New Quiz',
    description:
      'Create a brand-new custom quiz right here to start collecting and organizing questions from the bank',
    placement: 'inset-top-left',
  },
  {
    id: 'quiz-manage-topics',
    selector: '[data-tour-id="quiz-manage-topics"]',
    title: 'Topics Breakdown',
    description:
      'View the hierarchical discipline and topic coverage of questions currently in this quiz, and click any topic to filter the center question list',
    placement: 'inset-left',
  },
  {
    id: 'quiz-manage-structure',
    selector: '[data-tour-id="quiz-manage-structure"]',
    title: 'Structure',
    description:
      'Inspect overall, section, and group distributions across Topics, Bloom’s taxonomy levels, Difficulty, and question types to check design balance',
    placement: 'inset-right',
  },
  {
    id: 'quiz-manage-name-card',
    selector: '[data-tour-id="quiz-manage-name-card"]',
    title: 'Quiz Title',
    description:
      'Displays the active quiz title. For your own quizzes, click this card to rename the quiz inline; pre-built quiz titles are read-only until cloned',
    placement: 'inset-top-left',
  },
  {
    id: 'quiz-manage-list-card',
    selector: '[data-tour-id="quiz-manage-list-card"]',
    title: 'Quiz Question List',
    description:
      'Review, sort (#, Topic, Bloom, Diff), drag-and-drop to reorder, inspect, or remove questions in this quiz, including items organized inside sections and groups',
    placement: 'bottom-center',
  },
  {
    id: 'quiz-manage-add-section',
    selector: '[data-tour-id="quiz-manage-add-section"]',
    title: 'Add Section',
    description:
      'Create a named section to group quiz questions into ordered parts (such as by unit, exam part, or discipline)',
    placement: 'inset-left',
  },
  {
    id: 'quiz-manage-add-group',
    selector: '[data-tour-id="quiz-manage-add-group"]',
    title: 'Add Group',
    description:
      'Create a question group or randomized pool that draws a chosen subset of questions per delivery while maintaining topic balance',
    placement: 'inset-right',
  },
  {
    id: 'quiz-manage-preview',
    selector: '[data-tour-id="quiz-manage-preview"]',
    title: 'Preview Quiz',
    description:
      'Launch an interactive student-view preview of this quiz to test delivery',
    placement: 'inset-top-left',
  },
  {
    id: 'quiz-manage-share',
    selector: '[data-tour-id="quiz-manage-share"]',
    title: 'Share & Export',
    description:
      'Open export and sharing options — download LMS packages (D2L, QTI, Aiken), Word (.docx), printable sheets, JSON backups, or shareable links',
    placement: 'inset-top-right',
  },
  {
    id: 'quiz-share-lms',
    selector: '[data-tour-id="quiz-share-lms"]',
    title: 'LMS & QTI',
    description:
      'Export importable packages for D2L Brightspace, IMS QTI 1.2/2.1 (Canvas, Blackboard, Moodle), or Aiken plain text',
    tip: 'For pooled quizzes, choose a pool multiplier (1×–5×) to control how many randomized questions are bundled per group',
    placement: 'right',
  },
  {
    id: 'quiz-share-documents',
    selector: '[data-tour-id="quiz-share-documents"]',
    title: 'Documents & Print',
    description:
      'Download formatted Word exams with answer keys (.docx), printable HTML sheets, or Markdown files for offline editing and paper testing',
    placement: 'right',
  },
  {
    id: 'quiz-share-backup',
    selector: '[data-tour-id="quiz-share-backup"]',
    title: 'Share & Backup',
    description:
      'Copy an Educator Remix link or Student Practice link, assign this quiz to a linked course, or download a portable JSON backup',
    placement: 'right',
  },
  {
    id: 'courses-tab-toggle',
    selector: '[data-tour-id="courses-tab-toggle"]',
    title: 'My Courses vs. Pre-Builts',
    description:
      'Switch between your enrolled or created courses and the catalog of ready-made certification study tracks',
    placement: 'right',
  },
  {
    id: 'courses-my-panel',
    selector: '[data-tour-id="courses-my-panel"]',
    title: 'My Courses & Roster',
    description:
      'Create linked courses, send invite codes, assign quizzes, review shared learner attempts, and export Canvas/D2L CSV gradebooks',
    placement: 'inset-top-right',
  },
  {
    id: 'courses-prebuilts-panel',
    selector: '[data-tour-id="courses-prebuilts-panel"]',
    title: 'Pre-Built Courses',
    description:
      'Browse structured certification course tracks, preview module nodes, and assign ready-made assessments to your active courses',
    placement: 'inset-top-right',
  },
];

export const LEARNER_TUTORIAL_HOTSPOTS: ReadonlyArray<TutorialHotspotDefinition> = [
  ...SHARED_HEADER_HOTSPOTS,
  {
    id: 'learner-bottom-nav',
    selector: '[data-tour-id="learner-bottom-nav"]',
    title: 'Learner Navigation Dock',
    description:
      'Jump anytime between Assessments, History, Statistics, and Courses',
    placement: 'right',
  },
  {
    id: 'learner-assessments-toggle',
    selector: '[data-tour-id="learner-assessments-toggle"]',
    title: 'Pre-Builts vs. Custom Build',
    description:
      'Choose certification-aligned adaptive blueprints or build your own topic and semantic search practice sets',
    placement: 'right',
  },
  {
    id: 'learner-assessments-config',
    selector: '[data-tour-id="learner-assessments-config"]',
    title: 'Configure & Launch Assessment',
    description:
      'Customize discipline weights, question count (or Endless mode), and Tutor (instant rationales) vs. Exam delivery',
    tip: 'Turning off a topic automatically rebalances weights across the remaining topics',
    placement: 'inset-top-right',
  },
  {
    id: 'learner-history-tabs',
    selector: '[data-tour-id="learner-history-tabs"]',
    title: 'Attempt History Tabs',
    description:
      'Resume In Progress exams, review Complete rationales, retake Missed Only items, or manage Archived & Shared attempts',
    placement: 'right',
  },
  {
    id: 'learner-stats-root',
    selector: '[data-tour-id="learner-stats-root"]',
    title: 'Statistics & Global Benchmarks',
    description:
      'Filter your completed attempts by visibility, assessment type, and time range (including custom days) to track daily goals, discipline mastery, and weak-topic hotspots',
    placement: 'inset-top-right',
  },
  {
    id: 'learner-stats-export',
    selector: '[data-tour-id="learner-stats-export"]',
    title: 'Export & Print Report',
    description:
      'Download a CSV transcript of your completed attempts or print a formatted summary of your progress',
    placement: 'left',
  },
  {
    id: 'learner-courses-toggle',
    selector: '[data-tour-id="courses-tab-toggle"]',
    title: 'My Courses vs. Pre-Builts',
    description:
      'Switch between your joined courses and the catalog of self-paced pre-built certification study tracks',
    placement: 'right',
  },
  {
    id: 'learner-courses-my-panel',
    selector: '[data-tour-id="courses-my-panel"]',
    title: 'My Courses & Assignments',
    description:
      'Track your joined pre-built courses, or sign in with GitHub using a verified institutional email to join an educator’s course via invite code',
    placement: 'inset-top-right',
  },
  {
    id: 'learner-courses-prebuilts-panel',
    selector: '[data-tour-id="courses-prebuilts-panel"]',
    title: 'Pre-Built Courses',
    description:
      'Browse and join self-paced certification study tracks with structured module assessments — no account required',
    placement: 'inset-top-right',
  },
];

export function getTutorialHotspotsForMode(
  appMode: 'educator' | 'learner',
): ReadonlyArray<TutorialHotspotDefinition> {
  return appMode === 'educator' ? EDUCATOR_TUTORIAL_HOTSPOTS : LEARNER_TUTORIAL_HOTSPOTS;
}
