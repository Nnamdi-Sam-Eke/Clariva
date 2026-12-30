import { render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import LegalPage from './LegalPage';
import { LEGAL_IS_DRAFT, LEGAL_PAGES } from '../legal/content';

describe('LegalPage', () => {
  it.each(['terms', 'privacy'])('shows the %s page with a heading, contents and every section', (kind) => {
    render(<LegalPage kind={kind} />);
    const page = LEGAL_PAGES[kind];
    expect(screen.getByRole('heading', { level: 1, name: page.title })).toBeTruthy();
    expect(screen.getByText(/Last updated/)).toBeTruthy();
    const toc = screen.getByRole('navigation', { name: `${page.title} contents` });
    const links = within(toc).getAllByRole('link');
    expect(links).toHaveLength(page.sections.length);
    links.forEach((link) => {
      const target = document.getElementById(link.getAttribute('href').slice(1));
      expect(target).toBeTruthy();
      expect(target.tagName).toBe('H2');
    });
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(page.sections.length);
  });

  it('marks the current page, links to the other one and back to the app', () => {
    render(<LegalPage kind="privacy" homeHref="/app/" />);
    const nav = screen.getByRole('navigation', { name: 'Legal pages' });
    expect(within(nav).getByRole('link', { name: 'Privacy Policy' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('link', { name: 'Terms of Service' }).getAttribute('aria-current')).toBeNull();
    expect(within(nav).getByRole('link', { name: 'Terms of Service' }).getAttribute('href')).toBe('?page=terms');
    expect(screen.getByRole('link', { name: 'Read the Terms of Service' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Clariva' }).getAttribute('href')).toBe('/app/');
    expect(screen.getByRole('link', { name: 'Back to Clariva' }).getAttribute('href')).toBe('/app/');
    expect(screen.getByRole('link', { name: 'Skip to main content' }).getAttribute('href')).toBe('#legal-content');
  });

  it('shows the draft warning while the text is unreviewed', () => {
    render(<LegalPage kind="terms" />);
    expect(Boolean(screen.queryByRole('note'))).toBe(LEGAL_IS_DRAFT);
    if (LEGAL_IS_DRAFT) expect(screen.getByRole('note').textContent).toMatch(/not been reviewed by a lawyer/);
  });

  it('falls back to the terms for an unknown page', () => {
    render(<LegalPage kind="other" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Terms of Service' })).toBeTruthy();
  });

  it.each(['terms', 'privacy'])('has no automatically detectable accessibility problems (%s)', async (kind) => {
    render(<LegalPage kind={kind} />);
    const result = await axe.run(document.body, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] },
      rules: { 'color-contrast': { enabled: false } },
    });
    expect(result.violations.map((v) => `${v.id}: ${v.nodes[0].target.join(' ')}`)).toEqual([]);
  });
});
