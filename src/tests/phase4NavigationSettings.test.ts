import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createInitialSeedState } from '../data/seedData';
import { getRestrictedAdminNavItems, resolveBreadcrumbs, resolveActiveFunctionalArea } from '../lib/navigation';
import { canAccessRoute } from '../lib/permissions';
import { HelpSupportView, MySettingsView } from '../components/MySettingsView';

describe('Phase 4 navigation and personal settings', () => {
  it('keeps five primary destinations while exposing personal settings and help as utilities', () => {
    const state = createInitialSeedState();
    const user = state.users.find((item) => item.roleCode === 'EXTENSION_OFFICER')!;
    const utilities = getRestrictedAdminNavItems(user).deviceSystemItems;
    expect(utilities.map((item) => item.route)).toEqual(['tables', 'storage', 'settings', 'help', 'profile']);
    expect(canAccessRoute(user, 'settings')).toBe(true);
    expect(canAccessRoute(user, 'help')).toBe(true);
    expect(resolveActiveFunctionalArea('settings')).toBe('FA-06');
    expect(resolveActiveFunctionalArea('help')).toBe('FA-06');
    expect(resolveBreadcrumbs('settings').at(-1)?.label).toBe('My Settings');
    expect(resolveBreadcrumbs('help').at(-1)?.label).toBe('Help & Support');
  });

  it('renders personal preference controls without exposing restricted administration controls', () => {
    const state = createInitialSeedState();
    const user = state.users.find((item) => item.roleCode === 'EXTENSION_OFFICER')!;
    const html = renderToStaticMarkup(
      React.createElement(MySettingsView, {
        state,
        currentUser: user,
        onNavigate: () => {},
        onUpdatePreferences: () => {},
        onChangeLanguage: () => {},
        onChangeTextScale: () => {},
        onChangeHighContrast: () => {},
      })
    );
    expect(html).toContain('My Settings');
    expect(html).toContain('Language and appearance');
    expect(html).toContain('Dashboard customization');
    expect(html).toContain('Notifications and offline device');
    expect(html).toContain('Favorites and recent destinations');
    expect(html).toContain('Authorization is enforced at route and data-access boundaries');
    expect(html).not.toContain('User &amp; Role Admin');
    expect(html).not.toContain('HR Staffing Vault');
  });

  it('renders help/support paths to home, offline storage, and settings', () => {
    const html = renderToStaticMarkup(React.createElement(HelpSupportView, { onNavigate: () => {} }));
    expect(html).toContain('Help &amp; Support');
    expect(html).toContain('Open Home');
    expect(html).toContain('Open offline storage');
    expect(html).toContain('Open My Settings');
  });
});
