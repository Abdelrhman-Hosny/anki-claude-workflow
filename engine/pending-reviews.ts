// Prints each saved review the user sent that no session has applied yet: submittedAt newer than appliedAt.
// A file with no appliedAt key was saved before the page wrote one on Send, so it is never listed; an unreadable file is skipped.
// Run: bun engine/pending-reviews.ts
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const subjectsDir = join(import.meta.dir, '../subjects');
for (const subject of readdirSync(subjectsDir)) {
  const dir = join(subjectsDir, subject, 'reviews');
  if (!existsSync(dir)) continue;
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    let review;
    try {
      review = JSON.parse(readFileSync(join(dir, file), 'utf-8'));
    } catch {
      continue; // a file still being written
    }
    if (review && 'appliedAt' in review && review.submittedAt > (review.appliedAt ?? '')) console.log(`subjects/${subject}/reviews/${file} sent ${review.submittedAt}`);
  }
}
