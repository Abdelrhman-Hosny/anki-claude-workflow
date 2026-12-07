export const POINT_KINDS = ['rule', 'condition', 'definition', 'justification', 'dispute', 'fact', 'word-meaning', 'anecdote', 'trivia'] as const;
export type PointKind = (typeof POINT_KINDS)[number];
export const SUGGESTION_CODES = ['passes-rules', 'too-easy', 'duplicate', 'dropped-match', 'word-meaning', 'anecdote', 'trivia', 'common-term'] as const;
export type SuggestionCode = (typeof SUGGESTION_CODES)[number];
// A review-page Drop's reason: `known` is a good card whose fact the user already knows (no drafting signal); `not-worth` is low value
// (the drafting signal). Optional on a saved drop: duplicate-panel drops and reviews before 2026-12 carry none.
export const DROP_REASONS = ['known', 'not-worth'] as const;
export type DropReason = (typeof DROP_REASONS)[number];

export type CardType = 'Basic' | 'Basic (reversed)' | 'Cloze';

export interface Card {
  id: string;
  type: CardType;
  layer: string;
  tag: string;
  /** Q / Front / Text field, markdown syntax preserved (**bold**, {{c1::...}}) */
  front: string;
  /** A / Back / BackExtra field, multi-line (array joined with \n), markdown syntax preserved */
  back: string;
  /** LLM estimate for triage while reviewing drafts (card-rules.md → New cards → Difficulty); never sent to Anki */
  difficulty?: 'too-easy' | 'easy' | 'medium' | 'hard';
  /** Core (central, stressed by the teacher, needed later) vs good-to-know; sorts the review page only, never sent to Anki */
  importance?: 'core' | 'good-to-know';
  /** Why the point is in the lesson, a few words (card-rules.md → New cards → Why in the lesson); review page only, never sent to Anki */
  whyInLesson?: string;
  /** What kind of point it is; review page only, never sent to Anki */
  pointKind?: PointKind;
  /** The lesson term this card is about, a short label in the subject's language (e.g. 'entropy'); groups the file (card-rules.md → Card order); never sent to Anki */
  concept?: string;
  /** Ids of harder cards in the same concept that implicitly contain this one, filled by /audit; review page only, never sent to Anki */
  coveredBy?: string[];
}

export interface Topic {
  name: string;
  cards: Card[];
  file: string;
  deck?: string;
}
