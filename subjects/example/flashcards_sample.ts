// scope: source-only
import type { Card } from '../../engine/types';

// Invented sample cards showing the card shape; replace with your own subject.
export const sample: Card[] = [
  {
    id: 'sample-0001',
    type: 'Cloze',
    layer: 'A. Definitions',
    tag: 'Example::Sample::Definitions',
    front: [
      'Define **osmosis**.',
      '',
      '{{c1::The movement of water across a semipermeable membrane toward the higher solute concentration, e.g. a raisin swelling in water}}',
    ].join('\n'),
    back: [
      'The water moves, not the solute.',
      '(Source: Sample notes, p. 1)',
    ].join('\n'),
    difficulty: 'easy',
    importance: 'core',
    pointKind: 'definition',
    whyInLesson: "the notes' opening definition",
    concept: 'osmosis',
  },
  {
    id: 'sample-0002',
    type: 'Cloze',
    layer: 'B. Application',
    tag: 'Example::Sample::Application',
    front: [
      'A gas at 2 atm occupies 3 L. At constant temperature, what volume does it occupy at 6 atm?',
      '',
      '{{c1::1 L}}',
    ].join('\n'),
    back: [
      "Boyle's law: at constant temperature **pV stays constant**, so tripling the pressure cuts the volume to a third.",
      '(Source: Sample notes, p. 2)',
    ].join('\n'),
    difficulty: 'medium',
    importance: 'core',
    pointKind: 'rule',
    whyInLesson: 'the worked example in the notes',
    concept: "Boyle's law",
  },
  {
    id: 'sample-0003',
    type: 'Cloze',
    layer: 'C. Why',
    tag: 'Example::Sample::Why',
    front: [
      'Why did the printing press spread literacy faster than copying by hand?',
      '',
      '{{c1::It cut the cost and time per copy, so books reached far more readers}}',
    ].join('\n'),
    back: [
      'Cheaper books → a wider readership → more demand for reading.',
      '(Source: Sample notes, p. 3)',
    ].join('\n'),
    difficulty: 'medium',
    importance: 'good-to-know',
    pointKind: 'fact',
    whyInLesson: 'a side remark in the notes',
    concept: 'printing press',
  },
];
