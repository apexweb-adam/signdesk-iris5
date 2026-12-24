import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const sections = readFileSync('SUBMISSION.md', 'utf8').split(/^## /m).slice(1).map((section) => {
  const [title = '', ...body] = section.split('\n');
  return { title, text: body.join('\n').trim(), limit: Number(/\((\d+)\)$/.exec(title)?.[1]) };
}).filter((section) => section.limit);

it('covers every written field of the form', () => expect(sections).toHaveLength(11));
it.each(sections)('$title fits', ({ text, limit }) => {
  expect(text.length).toBeGreaterThan(0);
  expect(text.length).toBeLessThanOrEqual(limit);
});
