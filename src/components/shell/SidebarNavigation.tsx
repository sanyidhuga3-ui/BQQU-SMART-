import React, { useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import type { RouteKey, UserAccount } from '../../types/bqqu';
import type { PrimaryDestinationId } from '../../lib/informationArchitecture';
import { getRoleProfile } from '../../lib/permissions';
import { isParentModuleRoute } from '../../lib/moduleConsolidation';
import {
  getPrimaryDestinationNavGroups,
  getRestrictedAdminNavItems,
  isTopBarDestinationActive,
  MODULE_ROUTE_TO_CODE,
} from '../../lib/navigation';
import { useI18n } from '../../i18n';
import { renderNavIcon } from './navIcons';

const SEAL_IMAGE_SRC = '/src/assets/images/bqqu_institutional_seal_1797353263046.jpg';
const HIGHLAND_IMAGE_SRC = '/src/assets/images/oromia_highland_banner_1797353266317.jpg';

export interface SidebarNavigationProps {
  route: RouteKey;
  currentUser: UserAccount;
  activeAlertsCount: number;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onNavigate: (route: RouteKey, subTab?: string) => void;
}

const DEST_TITLE_KEYS: Record<
  PrimaryDestinationId,
  keyof import('../../i18n/translations').InstitutionalTranslationCatalog
> = {
  'DEST-01': 'nav.dest.home',
  'DEST-02': 'nav.dest.activities',
  'DEST-03': 'nav.dest.planningReports',
  'DEST-04': 'nav.dest.approvals',
  'DEST-05': 'nav.dest.performance',
};

export const SidebarNavigation: React.FC<SidebarNavigationProps> = ({
  route,
  currentUser,
  activeAlertsCount,
  collapsed,
  onToggleCollapsed,
  onNavigate,
}) => {
  const { t } = useI18n();
  const groups = getPrimaryDestinationNavGroups(currentUser, activeAlertsCount);
  const { restrictedAdminItems, deviceSystemItems } = getRestrictedAdminNavItems(currentUser);
  const roleProfile = getRoleProfile(currentUser.roleCode);
  const [sealFailed, setSealFailed] = useState(false);
  const [bannerFailed, setBannerFailed] = useState(false);

  const [expandedSubMenus, setExpandedSubMenus] = useState<Partial<Record<PrimaryDestinationId, boolean>>>({});

  const toggleSubMenu = (id: PrimaryDestinationId) => {
    setExpandedSubMenus((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <aside
      aria-label="Workspace sidebar navigation"
      className={`hidden lg:flex flex-col shrink-0 bg-[#0F2942] text-slate-100 border-r border-[#1B3D5E] no-print transition-[width] duration-150 ${
        collapsed ? 'w-[72px]' : 'w-[268px]'
      }`}
    >
      <div className="flex h-[calc(100vh-56px)] sticky top-14 flex-col justify-between p-3">
        {/* Institutional Brand Emblem & Collapse Toggle */}
        <div
          className={`mb-3 flex items-center border-b border-white/10 pb-3 ${
            collapsed ? 'flex-col gap-2' : 'justify-between gap-2'
          }`}
        >
          <div className={`flex items-center gap-2.5 min-w-0 ${collapsed ? 'justify-center' : ''}`}>
            {!sealFailed ? (
              <img
                src={SEAL_IMAGE_SRC}
                alt="BQQU Institutional Emblem"
                referrerPolicy="no-referrer"
                onError={() => setSealFailed(true)}
                className="h-9 w-9 shrink-0 rounded-full border border-emerald-400/40 bg-white object-cover"
              />
            ) : (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-emerald-400/40 bg-[#15803D] text-xs font-bold text-white">
                BQ
              </span>
            )}
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight text-white truncate">{t('app.name')}</div>
                <div className="text-[11px] text-slate-300 truncate">{t('app.tagline')}</div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label={collapsed ? 'Expand sidebar navigation' : 'Collapse sidebar navigation'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="bqqu-interactive flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 hover:bg-white/15 hover:text-white cursor-pointer"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Five Ordinary-User Primary Navigation Destinations + Restricted Admin + Utilities */}
        <nav className="flex-1 space-y-3 overflow-y-auto bqqu-scroll pr-0.5">
          <div className="space-y-1">
            {!collapsed && (
              <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {t('nav.navigationHeader')}
              </div>
            )}
            {groups.map((group, gIdx) => {
              const isDestActive = isTopBarDestinationActive(group.entryRoute, route);
              const secondaryItems = group.items.slice(1);
              const hasSubItems = secondaryItems.length > 0;
              const isExpanded = Boolean(expandedSubMenus[group.id] || (isDestActive && route !== group.entryRoute));
              const localizedGroupTitle = `${gIdx + 1} · ${t(DEST_TITLE_KEYS[group.id])}`;
              const primaryItem = group.items[0];
              const badgeCount = group.items.reduce((acc, item) => acc + (item.badgeCount || 0), 0);

              return (
                <div key={group.id} className="space-y-0.5">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-current={route === group.entryRoute ? 'page' : undefined}
                      onClick={() => onNavigate(group.entryRoute, primaryItem?.subTab)}
                      title={collapsed ? localizedGroupTitle : primaryItem?.label}
                      className={`flex flex-1 min-w-0 items-center ${
                        collapsed ? 'justify-center px-0' : 'justify-between px-2.5'
                      } min-h-[44px] rounded-lg py-2 text-left text-[13px] font-semibold cursor-pointer transition-colors ${
                        isDestActive
                          ? 'bg-[#15803D] text-white shadow-sm'
                          : 'text-slate-100 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        {renderNavIcon(primaryItem?.iconKey || 'home')}
                        {!collapsed && <span className="truncate">{localizedGroupTitle}</span>}
                      </span>
                      {!collapsed && badgeCount > 0 && (
                        <span className="ml-2 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums bg-white/20 text-white">
                          {badgeCount}
                        </span>
                      )}
                    </button>

                    {!collapsed && hasSubItems && (
                      <button
                        type="button"
                        onClick={() => toggleSubMenu(group.id)}
                        aria-expanded={isExpanded}
                        aria-label={`Toggle ${t(DEST_TITLE_KEYS[group.id])} subviews`}
                        className="flex h-10 w-8 shrink-0 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                      >
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform ${isExpanded ? '' : '-rotate-90'}`}
                          aria-hidden="true"
                        />
                      </button>
                    )}
                  </div>

                  {!collapsed && hasSubItems && isExpanded && (
                    <div className="ml-3 space-y-0.5 border-l border-white/15 pl-2.5 pt-0.5">
                      {secondaryItems.map((item) => {
                        const isItemActive =
                          route === item.route ||
                          (item.route === 'apps' &&
                            (isParentModuleRoute(route) ||
                              (route in MODULE_ROUTE_TO_CODE && route !== 'm14')));
                        return (
                          <button
                            key={item.id}
                            type="button"
                            aria-current={isItemActive ? 'page' : undefined}
                            onClick={() => onNavigate(item.route, item.subTab)}
                            className={`flex w-full items-center justify-between min-h-[38px] rounded-md px-2.5 py-1.5 text-left text-xs font-medium cursor-pointer transition-colors ${
                              isItemActive
                                ? 'bg-white/15 text-white font-semibold'
                                : 'text-slate-300 hover:bg-white/10 hover:text-white'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              {renderNavIcon(item.iconKey)}
                              <span className="truncate">{item.label}</span>
                            </span>
                            {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                              <span className="rounded bg-emerald-500/25 px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-emerald-200">
                                {item.badgeCount}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Separate Restricted Administration Section (rendered only if user holds admin/governance clearance) */}
          {restrictedAdminItems.length > 0 && (
            <div className="border-t border-white/10 pt-3 space-y-0.5">
              {!collapsed && (
                <div className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  <span>{t('nav.restrictedAdmin')}</span>
                </div>
              )}
              {restrictedAdminItems.map((item) => {
                const isActive = route === item.route;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => onNavigate(item.route, item.subTab)}
                    title={collapsed ? item.label : undefined}
                    className={`flex w-full items-center ${
                      collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'
                    } min-h-[42px] rounded-lg py-1.5 text-left text-xs font-medium cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-[#15803D] text-white'
                        : 'text-slate-200 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {renderNavIcon(item.iconKey)}
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </button>
                );
              })}
            </div>
          )}

          {/* Device Storage & Profile Utilities */}
          {deviceSystemItems.length > 0 && (
            <div className="border-t border-white/10 pt-2.5 space-y-0.5">
              {!collapsed && (
                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {t('nav.systemStorage')}
                </div>
              )}
              {deviceSystemItems.map((item) => {
                const isActive = route === item.route;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => onNavigate(item.route, item.subTab)}
                    title={collapsed ? item.label : undefined}
                    className={`flex w-full items-center ${
                      collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'
                    } min-h-[40px] rounded-lg py-1.5 text-left text-xs font-medium cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-white/15 text-white'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {renderNavIcon(item.iconKey)}
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </nav>

        {/* Institutional Highland Anchor + Active Operator Footer */}
        <div className="mt-3 space-y-2.5 border-t border-white/10 pt-3 text-xs">
          {!collapsed && !bannerFailed && (
            <div className="relative h-16 overflow-hidden rounded-lg border border-white/10">
              <img
                src={HIGHLAND_IMAGE_SRC}
                alt="Oromia agricultural highlands"
                referrerPolicy="no-referrer"
                onError={() => setBannerFailed(true)}
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0F2942]/90 via-[#0F2942]/45 to-transparent flex items-end p-2">
                <span className="text-[11px] font-medium leading-tight text-white">
                  Building a smarter, resilient Oromia institution
                </span>
              </div>
            </div>
          )}

          {collapsed ? (
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              title={`${currentUser.name} (${roleProfile.label})`}
              className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 font-bold text-white hover:bg-white/20 cursor-pointer"
            >
              {currentUser.name.slice(0, 2).toUpperCase()}
            </button>
          ) : (
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="min-w-0">
                <div className="font-semibold text-white truncate">{currentUser.name}</div>
                <div className="text-[11px] text-slate-300 truncate">{roleProfile.label}</div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('profile')}
                className="shrink-0 text-[11px] font-semibold text-emerald-300 hover:underline cursor-pointer"
              >
                {t('nav.roleMatrix')}
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
