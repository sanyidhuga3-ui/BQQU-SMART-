import React from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AppShell } from '../components/shell/AppShell';
import { MobileNavigationDrawer } from '../components/shell/MobileNavigationDrawer';
import { DataTableContainer, ErrorState } from '../components/ui/DataTable';
import { StandardModal } from '../components/ui/Modal';
import { Button, IconButton } from '../components/ui/Button';
import { PaginatedDataTable } from '../components/ui/PaginatedDataTable';
import { I18nProvider } from '../i18n';
import { createInitialSeedState } from '../data/seedData';

const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8');

const WIDTH_BANDS = [
  { name: 'small mobile', min: 320, max: 375 },
  { name: 'standard mobile', min: 376, max: 430 },
  { name: 'large mobile', min: 431, max: 767 },
  { name: 'tablet', min: 768, max: 1023 },
  { name: 'small desktop', min: 1024, max: 1279 },
  { name: 'large desktop', min: 1280, max: Infinity },
] as const;

const shellProps = () => {
  const seed = createInitialSeedState();
  const user = seed.users.find((item) => item.roleCode === 'EXTENSION_OFFICER')!;
  return {
    seed,
    user,
    route: 'home' as const,
    currentUser: user,
    isOnline: true,
    lastSavedAt: seed.lastSavedAt,
    activeAlertsCount: 1,
    sidebarCollapsed: false,
    onToggleSidebarCollapsed: () => {},
    mobileMenuOpen: false,
    onSetMobileMenuOpen: () => {},
    canGoBack: false,
    onBack: () => {},
    onNavigate: () => {},
    children: <div>Workspace Body</div>,
  };
};

describe('Phase 5 responsive width coverage', () => {
  it('documents all supported portrait and landscape width bands', () => {
    expect(WIDTH_BANDS).toHaveLength(6);
    expect(WIDTH_BANDS[0]).toMatchObject({ min: 320, max: 375 });
    expect(WIDTH_BANDS[5]).toMatchObject({ min: 1280, max: Infinity });
    expect(WIDTH_BANDS.every((band) => band.min >= 320)).toBe(true);
    expect(WIDTH_BANDS.every((band, index) => index === 0 || band.min === WIDTH_BANDS[index - 1].max + 1 || band.min === 1280)).toBe(true);
  });

  it('contains global overflow, scaling, safe-area, focus, and motion safeguards', () => {
    expect(css).toContain('html {');
    expect(css).toContain('overflow-x: hidden');
    expect(css).toContain('min-width: 320px');
    expect(css).toContain('max-width: 100%');
    expect(css).toContain('box-sizing: inherit');
    expect(css).toContain('html.bqqu-a11y-large-text');
    expect(css).toContain('.pt-safe');
    expect(css).toContain('.pb-safe');
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).toContain(':where(button, a, input, select, textarea, [tabindex]):focus-visible');
    expect(css).toContain('.bqqu-grid-min-0 > *');
  });
});

describe('Phase 5 semantic and interaction coverage', () => {
  it('renders shell landmarks, skip link, mobile quick navigation, and constrained main content', () => {
    const html = renderToStaticMarkup(React.createElement(AppShell, shellProps()));
    expect(html).toContain('href="#bqqu-main-content"');
    expect(html).toContain('bqqu-skip-link');
    expect(html).toContain('id="bqqu-main-content"');
    expect(html).toContain('aria-label="Mobile quick navigation"');
    expect(html).toContain('max-w-full');
    expect(html).toContain('min-w-0');
  });

  it('renders mobile drawer as a modal dialog with safe areas, close control, and touch-sized navigation', () => {
    const { user } = shellProps();
    const html = renderToStaticMarkup(
      <I18nProvider language="en" onChangeLanguage={() => {}}>
        <MobileNavigationDrawer
          open
          onClose={() => {}}
          route="home"
          currentUser={user}
          activeAlertsCount={0}
          isOnline
          lastSavedAt={Date.now()}
          onNavigate={() => {}}
          textScale="standard"
          onChangeTextScale={() => {}}
          highContrast={false}
          onChangeHighContrast={() => {}}
        />
      </I18nProvider>
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-label="Workspace mobile navigation"');
    expect(html).toContain('aria-label="Close navigation menu"');
    expect(html).toContain('pt-safe');
    expect(html).toContain('pb-safe');
    expect(html).toContain('min-h-[44px]');
  });

  it('renders modal semantics, narrow viewport containment, and a focusable close action', () => {
    const html = renderToStaticMarkup(
      <StandardModal open onClose={() => {}} title="Confirm change" subtitle="Review before saving">
        <button type="button">Continue</button>
      </StandardModal>
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby=');
    expect(html).toContain('aria-describedby=');
    expect(html).toContain('max-w-[calc(100vw-1rem)]');
    expect(html).toContain('aria-label="Close modal"');
  });

  it('renders a scroll-contained semantic table with caption, scoped headers, and sortable state', () => {
    const html = renderToStaticMarkup(
      <I18nProvider language="en" onChangeLanguage={() => {}}>
        <PaginatedDataTable
          caption="Accessible activity records"
          title="Activities"
          rows={[{ id: '1', name: 'Training', count: 3 }]}
          columns={[
            { key: 'name', header: 'Name', sortValue: (row) => row.name, render: (row) => row.name },
            { key: 'count', header: 'Count', sortValue: (row) => row.count, render: (row) => row.count },
          ]}
          getRowKey={(row) => row.id}
        />
      </I18nProvider>
    );
    expect(html).toContain('overflow-x-auto');
    expect(html).toContain('<caption class="sr-only">Accessible activity records</caption>');
    expect(html).toContain('scope="col"');
    expect(html).toContain('aria-sort="none"');
  });

  it('preserves touch targets and announces errors and loading/disabled states', () => {
    const buttonHtml = renderToStaticMarkup(<Button loading disabled>Save</Button>);
    const iconHtml = renderToStaticMarkup(<IconButton aria-label="Open filters"><span>F</span></IconButton>);
    const errorHtml = renderToStaticMarkup(<ErrorState message="Please correct the highlighted fields." />);
    expect(buttonHtml).toContain('min-h-[44px]');
    expect(buttonHtml).toContain('disabled');
    expect(buttonHtml).toContain('aria-busy="true"');
    expect(iconHtml).toContain('h-11 w-11');
    expect(iconHtml).toContain('aria-label="Open filters"');
    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain('Please correct the highlighted fields.');
  });
});
