import React from 'react';
import { Check, CircleHelp, ExternalLink, LayoutDashboard, RotateCcw, Save, Settings2, ShieldCheck, Smartphone, Star, Wifi } from 'lucide-react';
import type { CentralAppState, RouteKey, UserAccount } from '../types/bqqu';
import type { SupportedLanguage } from '../i18n';
import { Button, Card, SectionHeader } from './ui';

interface MySettingsViewProps {
  state: CentralAppState;
  currentUser: UserAccount;
  onNavigate: (route: RouteKey, subTab?: string) => void;
  onUpdatePreferences: (patch: Partial<CentralAppState['preferences']>) => void;
  onChangeLanguage: (language: SupportedLanguage) => void;
  onChangeTextScale: (scale: 'standard' | 'large') => void;
  onChangeHighContrast: (enabled: boolean) => void;
}

const preferencePatch = (
  patch: Partial<CentralAppState['preferences']>,
  onUpdatePreferences: MySettingsViewProps['onUpdatePreferences']
) => () => onUpdatePreferences(patch);

export const MySettingsView: React.FC<MySettingsViewProps> = ({
  state,
  currentUser,
  onNavigate,
  onUpdatePreferences,
  onChangeLanguage,
  onChangeTextScale,
  onChangeHighContrast,
}) => {
  const preferences = state.preferences;
  const favorites = preferences.favoriteRoutes || [];
  const recentRoutes = (preferences.recentRoutes || []).filter((route) => route !== 'settings').slice(0, 6);

  const toggleFavorite = (route: RouteKey) => {
    const next = favorites.includes(route) ? favorites.filter((item) => item !== route) : [...favorites, route].slice(-8);
    onUpdatePreferences({ favoriteRoutes: next });
  };

  const resetPersonalSettings = () => {
    onUpdatePreferences({
      compactTables: false,
      defaultAgTool: 'calculator',
      textScale: 'standard',
      highContrast: false,
      theme: 'light',
      tileOrder: [],
      remindersEnabled: true,
      reminderLeadDays: 3,
      favoriteRoutes: [],
    });
    onChangeTextScale('standard');
    onChangeHighContrast(false);
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="My Settings · Personal workspace"
        subtitle={`Personal preferences for ${currentUser.name}. These settings apply only to this operator and do not change System Administration.`}
        actions={<Button variant="outline" size="sm" onClick={resetPersonalSettings}><RotateCcw className="h-4 w-4" aria-hidden="true" />Reset personal settings</Button>}
      />

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <div className="flex items-start gap-3">
            <Settings2 className="mt-0.5 h-5 w-5 text-[#15803D]" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold text-[#0F2942]">Language and appearance</h2>
              <p className="mt-1 text-sm text-slate-500">Change display preferences without leaving your current workflow.</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-medium text-slate-700">Language
                  <select value={preferences.preferredLanguage || 'en'} onChange={(e) => onChangeLanguage(e.target.value as SupportedLanguage)} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
                    <option value="en">English</option><option value="om">Afaan Oromoo</option><option value="am">አማርኛ (Amharic)</option>
                  </select>
                </label>
                <label className="text-sm font-medium text-slate-700">Theme
                  <select value={preferences.theme || (preferences.highContrast ? 'high-contrast' : 'light')} onChange={(e) => { const value = e.target.value as 'light' | 'high-contrast'; onUpdatePreferences({ theme: value }); onChangeHighContrast(value === 'high-contrast'); }} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
                    <option value="light">Standard light</option><option value="high-contrast">High contrast</option>
                  </select>
                </label>
                <fieldset className="sm:col-span-2"><legend className="text-sm font-medium text-slate-700">Text size</legend><div className="mt-2 flex flex-wrap gap-2">
                  {(['standard', 'large'] as const).map((value) => <button key={value} type="button" aria-pressed={(preferences.textScale || 'standard') === value} onClick={() => onChangeTextScale(value)} className={`min-h-[44px] rounded-lg border px-3 text-sm font-semibold ${(preferences.textScale || 'standard') === value ? 'border-[#0F2942] bg-[#0F2942] text-white' : 'border-slate-300 bg-white text-slate-700'}`}>{value === 'standard' ? 'Standard text' : 'Large text'}</button>)}
                </div></fieldset>
              </div>
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-start gap-3"><LayoutDashboard className="mt-0.5 h-5 w-5 text-[#15803D]" aria-hidden="true" /><div className="min-w-0 flex-1">
            <h2 className="font-semibold text-[#0F2942]">Dashboard customization</h2>
            <p className="mt-1 text-sm text-slate-500">Choose a starting layout for the Performance dashboard. Data visibility remains governed by your role.</p>
            <div className="mt-4 flex flex-wrap gap-2">{[['balanced', 'Balanced overview'], ['field-first', 'Field-first'], ['reporting-first', 'Reporting-first']].map(([value, label]) => <button key={value} type="button" aria-pressed={(preferences.tileOrder?.[0] || 'balanced') === value} onClick={preferencePatch({ tileOrder: [value] }, onUpdatePreferences)} className={`min-h-[44px] rounded-lg border px-3 text-sm font-semibold ${(preferences.tileOrder?.[0] || 'balanced') === value ? 'border-[#15803D] bg-emerald-50 text-[#166534]' : 'border-slate-300 bg-white text-slate-700'}`}>{label}</button>)}</div>
            <div className="mt-4 flex items-center justify-between rounded-lg bg-slate-50 p-3 text-sm"><span>Compact data tables</span><button type="button" role="switch" aria-checked={preferences.compactTables} onClick={preferencePatch({ compactTables: !preferences.compactTables }, onUpdatePreferences)} className={`min-h-[40px] rounded-lg px-3 font-semibold ${preferences.compactTables ? 'bg-[#0F2942] text-white' : 'border border-slate-300 bg-white text-slate-700'}`}>{preferences.compactTables ? 'On' : 'Off'}</button></div>
          </div></div>
        </Card>

        <Card>
          <div className="flex items-start gap-3"><Smartphone className="mt-0.5 h-5 w-5 text-[#15803D]" aria-hidden="true" /><div className="min-w-0 flex-1">
            <h2 className="font-semibold text-[#0F2942]">Notifications and offline device</h2>
            <p className="mt-1 text-sm text-slate-500">Control personal reminders and the defaults used for field work on this device.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium text-slate-700">Default agricultural tool<select value={preferences.defaultAgTool} onChange={(e) => onUpdatePreferences({ defaultAgTool: e.target.value as CentralAppState['preferences']['defaultAgTool'] })} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"><option value="calculator">Calculator</option><option value="calendar">Crop calendar</option><option value="converter">Unit converter</option><option value="weather">Weather cache</option></select></label><label className="text-sm font-medium text-slate-700">Reminder lead time<select value={preferences.reminderLeadDays || 3} onChange={(e) => onUpdatePreferences({ reminderLeadDays: Number(e.target.value) })} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"><option value="1">1 day</option><option value="3">3 days</option><option value="7">7 days</option></select></label></div>
            <div className="mt-3 flex items-center justify-between rounded-lg bg-slate-50 p-3 text-sm"><span>Workflow deadline reminders</span><button type="button" role="switch" aria-checked={preferences.remindersEnabled !== false} onClick={preferencePatch({ remindersEnabled: preferences.remindersEnabled === false }, onUpdatePreferences)} className={`min-h-[40px] rounded-lg px-3 font-semibold ${preferences.remindersEnabled !== false ? 'bg-[#15803D] text-white' : 'border border-slate-300 bg-white text-slate-700'}`}>{preferences.remindersEnabled !== false ? 'On' : 'Off'}</button></div>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => onNavigate('storage')}><Wifi className="h-4 w-4" aria-hidden="true" />Manage offline storage & sync</Button>
          </div></div>
        </Card>

        <Card>
          <div className="flex items-start gap-3"><Star className="mt-0.5 h-5 w-5 text-[#15803D]" aria-hidden="true" /><div className="min-w-0 flex-1">
            <h2 className="font-semibold text-[#0F2942]">Favorites and recent destinations</h2>
            <p className="mt-1 text-sm text-slate-500">Pin frequently used workspaces and return to recent destinations quickly.</p>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">{[['home', 'Home'], ['apps', 'My Activities'], ['planning', 'Planning'], ['reports', 'Reports'], ['approvals', 'Approvals'], ['dashboard', 'Performance']].map(([route, label]) => { const r = route as RouteKey; const selected = favorites.includes(r); return <button key={route} type="button" onClick={() => toggleFavorite(r)} aria-pressed={selected} className={`flex min-h-[44px] items-center justify-between rounded-lg border px-3 text-left text-sm font-semibold ${selected ? 'border-amber-400 bg-amber-50 text-amber-900' : 'border-slate-200 bg-white text-slate-700'}`}><span>{label}</span>{selected ? <Check className="h-4 w-4" aria-hidden="true" /> : <Star className="h-4 w-4" aria-hidden="true" />}</button>; })}</div>
            {recentRoutes.length > 0 && <div className="mt-4"><div className="text-xs font-bold uppercase tracking-wider text-slate-500">Recently visited</div><div className="mt-2 flex flex-wrap gap-2">{recentRoutes.map((r) => <button key={r} type="button" onClick={() => onNavigate(r)} className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0F2942]">{r.replace(/_/g, ' ')}</button>)}</div></div>}
          </div></div>
        </Card>
      </div>

      <Card className="border-[#dbeafe] bg-[#eff6ff]">
        <div className="flex items-start gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 text-[#0F2942]" aria-hidden="true" /><div><h2 className="font-semibold text-[#0F2942]">Privacy and authorization</h2><p className="mt-1 text-sm text-slate-600">Personal settings do not grant access to HR, M15, restricted administration, or any other protected data. Authorization is enforced at route and data-access boundaries.</p></div></div>
      </Card>
    </div>
  );
};

export const HelpSupportView: React.FC<Pick<MySettingsViewProps, 'onNavigate'>> = ({ onNavigate }) => (
  <div className="space-y-5"><SectionHeader title="Help & Support · Workspace assistance" subtitle="Find guidance for navigation, offline work, data protection, and common workflow actions." />
    <div className="grid gap-4 md:grid-cols-3"><Card><CircleHelp className="h-5 w-5 text-[#15803D]" aria-hidden="true" /><h2 className="mt-3 font-semibold text-[#0F2942]">Getting started</h2><p className="mt-1 text-sm text-slate-600">Use the five primary destinations for daily work. Search and notifications are always available from the utility area.</p><Button variant="outline" size="sm" className="mt-4" onClick={() => onNavigate('home')}>Open Home</Button></Card><Card><Wifi className="h-5 w-5 text-[#15803D]" aria-hidden="true" /><h2 className="mt-3 font-semibold text-[#0F2942]">Offline and sync</h2><p className="mt-1 text-sm text-slate-600">Review saved state, queued writes, backups, and synchronization diagnostics before leaving connectivity.</p><Button variant="outline" size="sm" className="mt-4" onClick={() => onNavigate('storage')}>Open offline storage</Button></Card><Card><Save className="h-5 w-5 text-[#15803D]" aria-hidden="true" /><h2 className="mt-3 font-semibold text-[#0F2942]">Personal preferences</h2><p className="mt-1 text-sm text-slate-600">Change language, text size, dashboard layout, reminders, and favorite workspaces in one place.</p><Button variant="outline" size="sm" className="mt-4" onClick={() => onNavigate('settings')}>Open My Settings</Button></Card></div>
    <Card><h2 className="font-semibold text-[#0F2942]">Support note</h2><p className="mt-2 text-sm text-slate-600">When reporting an issue, include the screen name, approximate time, whether the device was online, and the visible error message. Never include passcodes or confidential M15/HR details.</p><div className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-[#15803D]"><ExternalLink className="h-4 w-4" aria-hidden="true" />Institutional support channel</div></Card>
  </div>
);
