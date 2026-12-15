from pathlib import Path

root = Path('/home/ubuntu/bqqu-smart/nested')

def replace(path, old, new):
    p = root / path
    s = p.read_text()
    if old not in s:
        raise SystemExit(f'missing pattern in {path}: {old[:120]}')
    p.write_text(s.replace(old, new, 1))

# Route and preference types
replace('src/types/bqqu.ts', "  | 'profile'\n  | 'users'", "  | 'profile'\n  | 'settings'\n  | 'help'\n  | 'users'")
replace('src/types/bqqu.ts', "  highContrast?: boolean;\n  activeDepartmentCode?: string;", "  highContrast?: boolean;\n  theme?: 'light' | 'high-contrast';\n  favoriteRoutes?: RouteKey[];\n  activeDepartmentCode?: string;")

# Permissions: settings/help are personal utilities available to every signed-in role.
replace('src/lib/permissions.ts', "  'search', 'profile', 'storage', 'tables',", "  'search', 'profile', 'settings', 'help', 'storage', 'tables',")

# Navigation typing/icons and functional area.
replace('src/lib/navigation.ts', "    | 'profile'\n    | 'storage'", "    | 'profile'\n    | 'settings'\n    | 'help'\n    | 'storage'")
replace('src/lib/navigation.ts', "    route === 'profile'\n  ) {", "    route === 'profile' ||\n    route === 'settings' ||\n    route === 'help'\n  ) {")
replace('src/lib/navigation.ts', "  if (canAccessRoute(user, 'profile')) {\n    deviceSystemItems.push({", "  if (canAccessRoute(user, 'settings')) {\n    deviceSystemItems.push({\n      id: 'nav-sys-settings',\n      route: 'settings',\n      label: 'My Settings',\n      iconKey: 'settings',\n    });\n  }\n  if (canAccessRoute(user, 'help')) {\n    deviceSystemItems.push({\n      id: 'nav-sys-help',\n      route: 'help',\n      label: 'Help & Support',\n      iconKey: 'help',\n    });\n  }\n  if (canAccessRoute(user, 'profile')) {\n    deviceSystemItems.push({")
replace('src/lib/navigation.ts', "  profile: { groupLabel: 'System & Preferences', label: 'Profile & Role Matrix' },\n  storage:", "  profile: { groupLabel: 'System & Preferences', label: 'Profile & Role Matrix' },\n  settings: { groupLabel: 'System & Preferences', label: 'My Settings' },\n  help: { groupLabel: 'System & Preferences', label: 'Help & Support' },\n  storage:")

# Icon rendering.
replace('src/components/shell/navIcons.tsx', "    case 'profile':\n      return <User", "    case 'settings':\n      return <Settings\n        className={className}\n        aria-hidden=\"true\"\n      />;\n    case 'help':\n      return <CircleHelp\n        className={className}\n        aria-hidden=\"true\"\n      />;\n    case 'profile':\n      return <User")
replace('src/components/shell/navIcons.tsx', "import {", "import { CircleHelp, Settings,")

# App imports and route rendering.
replace('src/App.tsx', "import { HomeScreen } from './components/HomeScreen';", "import { HomeScreen } from './components/HomeScreen';\nimport { HelpSupportView, MySettingsView } from './components/MySettingsView';")
# recent route persistence inside navigate
old = "      setRoute(targetRoute);\n      setSubTab(targetSub);\n      setMobileMenuOpen(false);"
new = "      setRoute(targetRoute);\n      setSubTab(targetSub);\n      commitState((prev) => {\n        const recentRoutes = [targetRoute, ...(prev.preferences.recentRoutes || []).filter((item) => item !== targetRoute)].slice(0, 12);\n        return { ...prev, preferences: { ...prev.preferences, recentRoutes } };\n      });\n      setMobileMenuOpen(false);"
replace('src/App.tsx', old, new)
replace('src/App.tsx', "    [currentUser, route, subTab]\n  );", "    [commitState, currentUser, route, subTab]\n  );",)
# preferences update helper after high contrast handler
marker = "  // Enforce AuthGateScreen whenever no verified local session is unlocked (DEF-01)"
insert = "  const handleUpdatePreferences = useCallback(\n    (patch: Partial<CentralAppState['preferences']>) => {\n      commitState((prev) => ({ ...prev, preferences: { ...prev.preferences, ...patch } }));\n    },\n    [commitState]\n  );\n\n"
replace('src/App.tsx', marker, insert + marker)
# Add handlers/props are already available in render; insert routes before governance block.
marker2 = "      {(route === 'configuration' ||\n        route === 'notifications' ||"
insert2 = "      {route === 'settings' && (\n        <MySettingsView\n          state={state}\n          currentUser={currentUser}\n          onNavigate={navigate}\n          onUpdatePreferences={handleUpdatePreferences}\n          onChangeLanguage={handleChangeLanguage}\n          onChangeTextScale={handleChangeTextScale}\n          onChangeHighContrast={handleChangeHighContrast}\n        />\n      )}\n\n      {route === 'help' && <HelpSupportView onNavigate={navigate} />}\n\n"
replace('src/App.tsx', marker2, insert2 + marker2)
# Make settings/help excluded from Governance mode union/condition by not adding them there.

# Add state import type if not already present (App already imports CentralAppState in its type import block).

# Add settings/help to active area test mapping handled by nav, no other changes.
