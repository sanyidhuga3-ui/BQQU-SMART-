import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('leaflet', () => ({ default: {} }));

import { createInitialSeedState } from '../data/seedData';
import { APPROVED_DEPARTMENTS_18 } from '../data/approvedBaseline/referenceRegisters';
import { I18nProvider } from '../i18n';
import { AppShell } from '../components/shell/AppShell';
import { MobileNavigationDrawer } from '../components/shell/MobileNavigationDrawer';
import { HomeScreen } from '../components/HomeScreen';
import {
  getPrimaryDestinationNavGroups,
  getRestrictedAdminNavItems,
  isTopBarDestinationActive,
  TOP_BAR_LINKS,
} from '../lib/navigation';
import { canAccessDepartment } from '../lib/permissions';

const noop = () => {};

describe('Phase 1 — Institutional Home Portal & Five-Destination Navigation (Gate G1)', () => {
  const seed = createInitialSeedState();

  it('renders Institutional Home Portal with campus hero, BQQU seal, zero-pill telemetry, and D01-D18 directory', () => {
    const admin = seed.users.find((u) => u.roleCode === 'ADMIN')!;

    const html = renderToStaticMarkup(
      React.createElement(I18nProvider, {
        language: 'en',
        onChangeLanguage: noop,
        children: React.createElement(HomeScreen, {
          state: seed,
          currentUser: admin,
          onNavigate: noop,
          onUpdatePeriodFilter: noop,
          onUpdateDefaultLocation: noop,
          onUpdateDepartmentContext: noop,
          onToggleReminders: noop,
          onLockSession: noop,
        }),
      })
    );

    // Visual assets & fallback safety
    expect(html).toContain('hero_bqqu_campus_1797353263810.jpg');
    expect(html).toContain('bqqu_institutional_seal_1797353263046.jpg');
    expect(html).toContain('referrerPolicy="no-referrer"');

    // Core portal zones
    expect(html).toContain('Institutional Agricultural Operations Home');
    expect(html).toContain('Department Directory (D01–D18)');
    expect(html).toContain('Service Discovery &amp; Workspaces');
    expect(html).toContain('Personal Priority Panel');
    expect(html).toContain('Recent Activities &amp; Notices');
    expect(html).toContain('Open Command Center');

    // All 18 approved departments appear for institutional admin
    for (const dept of APPROVED_DEPARTMENTS_18) {
      expect(html).toContain(dept.code);
    }

    // Duplicated module directory & full GIS map excluded from Home Portal
    expect(html).not.toContain('Consolidated Parent &amp; Standalone Modules');
    expect(html).not.toContain('Geographic Operations Coverage — Oromia');
  });

  it('standardizes exactly 5 ordinary-user primary destinations across header, sidebar, mobile bottom nav, and drawer', () => {
    const da = seed.users.find((u) => u.roleCode === 'EXTENSION_OFFICER')!;

    expect(TOP_BAR_LINKS.map((l) => l.label)).toEqual([
      'Home',
      'My Activities',
      'Planning & Reports',
      'Approvals',
      'Performance',
    ]);
    expect(getPrimaryDestinationNavGroups(da, 1)).toHaveLength(5);

    // Route highlight consistency across destination aliases
    expect(isTopBarDestinationActive('home', 'home')).toBe(true);
    expect(isTopBarDestinationActive('home', 'department')).toBe(true);
    expect(isTopBarDestinationActive('apps', 'tasks')).toBe(true);
    expect(isTopBarDestinationActive('reports', 'planning')).toBe(true);
    expect(isTopBarDestinationActive('approvals', 'approvals')).toBe(true);
    expect(isTopBarDestinationActive('dashboard', 'm14')).toBe(true);

    const shellHtml = renderToStaticMarkup(
      React.createElement(I18nProvider, {
        language: 'en',
        onChangeLanguage: noop,
        children: React.createElement(AppShell, {
          route: 'home',
          currentUser: da,
          isOnline: false,
          lastSavedAt: seed.lastSavedAt,
          activeAlertsCount: 1,
          sidebarCollapsed: false,
          onToggleSidebarCollapsed: noop,
          mobileMenuOpen: false,
          onSetMobileMenuOpen: noop,
          canGoBack: false,
          onBack: noop,
          onNavigate: noop,
          children: React.createElement('div', null, 'Portal Content'),
        }),
      })
    );

    // Header + sidebar + mobile bottom bar share the 5 destinations cleanly
    expect(shellHtml).toContain('oromia_highland_banner_1797353266317.jpg');
    expect(shellHtml).toContain('1 · Home');
    expect(shellHtml).toContain('2 · My Activities');
    expect(shellHtml).toContain('3 · Planning &amp; Reports');
    expect(shellHtml).toContain('4 · Approvals');
    expect(shellHtml).toContain('5 · Performance');
    // SixAreaContextStrip suppressed on Home Portal
    expect(shellHtml).not.toContain('Six Functional Areas');

    const drawerHtml = renderToStaticMarkup(
      React.createElement(I18nProvider, {
        language: 'om',
        onChangeLanguage: noop,
        children: React.createElement(MobileNavigationDrawer, {
          open: true,
          onClose: noop,
          route: 'home',
          currentUser: da,
          activeAlertsCount: 1,
          isOnline: false,
          lastSavedAt: seed.lastSavedAt,
          onNavigate: noop,
          textScale: 'standard',
          onChangeTextScale: noop,
          highContrast: false,
          onChangeHighContrast: noop,
        }),
      })
    );

    // Localized 5 destinations appear cleanly in mobile drawer without admin/HR/M15 leakage
    expect(drawerHtml).toContain('1 · Mana');
    expect(drawerHtml).toContain('2 · Hojiiwwan Koo');
    expect(drawerHtml).toContain('3 · Karoora fi Gabaasa');
    expect(drawerHtml).toContain('4 · Mirkaneessa');
    expect(drawerHtml).toContain('5 · Raawwii');
    expect(drawerHtml).not.toContain('HR Staffing Vault');
    expect(drawerHtml).not.toContain('User &amp; Role Admin');
  });

  it('enforces RBAC isolation for M15, HR PII, Restricted Admin, and department scope on Home & Navigation', () => {
    const da = seed.users.find((u) => u.roleCode === 'EXTENSION_OFFICER')!;
    const caseOfficer = seed.users.find((u) => u.roleCode === 'CASE_OFFICER')!;
    const hrManager = seed.users.find((u) => u.roleCode === 'HR_MANAGER')!;

    expect(getRestrictedAdminNavItems(da).restrictedAdminItems).toHaveLength(0);
    expect(getRestrictedAdminNavItems(hrManager).restrictedAdminItems.map((i) => i.route)).toContain('hr');

    const deptUser = { ...da, scopeType: 'DEPARTMENT' as const, departmentId: 'D04' };
    expect(canAccessDepartment(deptUser, 'D04').allowed).toBe(true);
    expect(canAccessDepartment(deptUser, 'D01').allowed).toBe(false);

    const deptHomeHtml = renderToStaticMarkup(
      React.createElement(I18nProvider, {
        language: 'en',
        onChangeLanguage: noop,
        children: React.createElement(HomeScreen, {
          state: seed,
          currentUser: deptUser,
          onNavigate: noop,
          onUpdatePeriodFilter: noop,
        }),
      })
    );
    expect(deptHomeHtml).toContain('D04');
    expect(deptHomeHtml).not.toContain('M15 Confidential Safeguards');
    expect(deptHomeHtml).not.toContain('HR Staffing Registry Vault');

    const caseOfficerHtml = renderToStaticMarkup(
      React.createElement(I18nProvider, {
        language: 'en',
        onChangeLanguage: noop,
        children: React.createElement(HomeScreen, {
          state: seed,
          currentUser: caseOfficer,
          onNavigate: noop,
          onUpdatePeriodFilter: noop,
        }),
      })
    );
    expect(caseOfficerHtml).toContain('M15 Confidential Safeguards');
  });
});
