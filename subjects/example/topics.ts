// Topic registry: maps topic name -> cards -> source file, in Anki order. Read by engine/to-anki.ts, engine/check-leaks.ts, engine/review.ts and /sync.
import type { Topic } from '../../engine/types';
import { sample } from './flashcards_sample';

export const DEFAULT_DECK = 'Example';

export const ALL_TOPICS: Topic[] = [
  { name: 'sample', cards: sample, file: 'flashcards_sample.ts' },
];
