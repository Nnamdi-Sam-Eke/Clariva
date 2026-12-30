import { describe, expect, it } from 'vitest';
import {
  LEGAL_IS_DRAFT, LEGAL_PAGES, LEGAL_UPDATED, LEGAL_VERSION, placeholdersIn,
} from './content';

const textOf = (page) => [page.intro, ...page.sections.flatMap((section) => [section.heading, ...section.body.flatMap((block) => (typeof block === 'string' ? [block] : block.list))])].join('\n');

describe('legal content', () => {
  it('has both documents with unique, non-empty sections', () => {
    expect(Object.keys(LEGAL_PAGES).sort()).toEqual(['privacy', 'terms']);
    Object.values(LEGAL_PAGES).forEach((page) => {
      expect(page.title).toBeTruthy();
      expect(page.sections.length).toBeGreaterThan(8);
      const headings = page.sections.map((section) => section.heading);
      expect(new Set(headings).size).toBe(headings.length);
      page.sections.forEach((section) => expect(section.body.length).toBeGreaterThan(0));
    });
    expect(LEGAL_VERSION).toMatch(/\d{4}-\d{2}/);
    expect(LEGAL_UPDATED).toMatch(/2026/);
  });

  it('cannot be marked final while any [placeholder] remains', () => {
    const open = placeholdersIn();
    if (!LEGAL_IS_DRAFT) expect(open).toEqual([]);
    else expect(open.length).toBeGreaterThan(0);
  });

  it('lists the open placeholders so none is missed', () => {
    const open = placeholdersIn();
    expect(open).toEqual(expect.arrayContaining(['[Company name]', '[support email address]']));
    expect(open.some((item) => item.includes('governing law'))).toBe(true);
    expect(placeholdersIn({ x: { intro: 'Hello [one] and [two]', sections: [{ heading: 'h', body: ['no brackets', { list: ['an [item]'] }] }] } }))
      .toEqual(['[one]', '[two]', '[item]']);
  });

  it('describes what the app really does', () => {
    const terms = textOf(LEGAL_PAGES.terms);
    expect(terms).toMatch(/does not take payment/);
    expect(terms).toMatch(/naira or US dollars/);
    expect(terms).toMatch(/never converts between currencies/);
    expect(terms).toMatch(/at least 18/);
    expect(terms).toMatch(/offline demo/);
    expect(terms).toMatch(/catalogue link/);
    const privacy = textOf(LEGAL_PAGES.privacy);
    expect(privacy).toMatch(/do not sell your personal information/);
    expect(privacy).toMatch(/Firebase/);
    expect(privacy).toMatch(/download a copy of your data/);
    expect(privacy).toMatch(/offline demo/);
    expect(privacy).toMatch(/under 18/);
  });
});
