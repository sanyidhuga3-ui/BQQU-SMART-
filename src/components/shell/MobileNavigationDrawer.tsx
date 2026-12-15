import React, { useEffect, useRef } from 'react';
import { Lock, X } from 'lucide-react';
import type { RouteKey, UserAccount } from '../../types/bqqu';
import { getRoleProfile } from '../../lib/permissions';
import { isParentModuleRoute } from '../../lib/moduleConsolidation';
import {
  getPrimaryDestinationNavGroups,
  getRestrictedAdminNavItems,
  MODULE_ROUTE_TO_CODE,
} from '../../lib/navigation';
import { useI18n } from '../../i18n';
import { IconButton, LanguageAndA11yControls, OfflineStatusIndicator } from '../ui';
import { renderNavIcon } from './navIcons';
import type { PrimaryDestinationId } from '../../lib/informationArchitecture';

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

export interface MobileNavigationDrawerProps {
  open: boolean;
  onClose: () => void;
  route: RouteKey;
  currentUser: UserAccount;
  activeAlertsCount: number;
  isOnline: boolean;
  lastSavedAt: number;
  onNavigate: (route: RouteKey, subTab?: string) => void;
  textScale?: 'standard' | 'large';
  onChangeTextScale?: (scale: 'standard' | 'large') => void;
  highContrast?: boolean;
  onChangeHighContrast?: (hc: boolean) => void;
}

export const MobileNavigationDrawer: React.FC<MobileNavigationDrawerProps> = ({
  open,
  onClose,
  route,
  currentUser,
  activeAlertsCount,
  isOnline,
  lastSavedAt,
  onNavigate,
  textScale = 'standard',
  onChangeTextScale,
  highContrast = false,
  onChangeHighContrast,
}) => {
  const { language, setLanguage, t } = useI18n();
  const drawerRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const groups = getPrimaryDestinationNavGroups(currentUser, activeAlertsCount);
  const { restrictedAdminItems, deviceSystemItems } = getRestrictedAdminNavItems(currentUser);
  const roleProfile = getRoleProfile(currentUser.roleCode);

  useEffect(() => {
    if (!open) return;
    previouslyFocusedRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => {
      const firstControl = drawerRef.current?.querySelector<HTMLElement>('button, a, select, input, [tabindex]:not([tabindex="-1"])');
      firstControl?.focus();
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'Tab' && drawerRef.current) {
        const focusable = Array.from(
          drawerRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocusedRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex lg:hidden no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Workspace mobile navigation"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Drawer Panel */}
      <div ref={drawerRef} className="bqqu-shell-surface relative z-10 flex h-full w-[84vw] max-w-[320px] flex-col shadow-2xl pt-safe pb-safe">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div>
            <div className="text-sm font-bold text-[#0F2942]">{t('app.name')}</div>
            <div className="text-[11px] text-slate-500">{t('app.tagline')}</div>
          </div>
          <IconButton aria-label="Close navigation menu" size="sm" onClick={onClose}>
            <X className="h-4 w-4" aria-hidden="true" />
          </IconButton>
        </div>

        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 space-y-2">
          <OfflineStatusIndicator
            isOnline={isOnline}
            lastSavedAt={lastSavedAt}
            onClick={() => {
              onNavigate('storage');
              onClose();
            }}
          />
          {onChangeTextScale && onChangeHighContrast && (
            <LanguageAndA11yControls
              language={language}
              onChangeLanguage={setLanguage}
              textScale={textScale}
              onChangeTextScale={onChangeTextScale}
              highContrast={highContrast}
              onChangeHighContrast={onChangeHighContrast}
              compact
            />
          )}
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto bqqu-scroll p-3">
          {groups.map((group, gIdx) => (
            <div key={group.id} className="space-y-1">
              <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                {`${gIdx + 1} · ${t(DEST_TITLE_KEYS[group.id])}`}
              </div>
              {group.items.map((item) => {
                const isActive =
                  route === item.route ||
                  (item.route === 'apps' &&
                    (isParentModuleRoute(route) ||
                      (route in MODULE_ROUTE_TO_CODE && route !== 'm14')));
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => {
                      onNavigate(item.route, item.subTab);
                      onClose();
                    }}
                    className={`flex min-h-[44px] w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium cursor-pointer ${
                      isActive
                        ? 'bg-[#0F2942] text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      {renderNavIcon(item.iconKey)}
                      <span className="truncate">{item.label}</span>
                    </span>
                    {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                      <span className="font-mono text-[11px] font-bold tabular-nums">
                        {item.badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}

          {restrictedAdminItems.length > 0 && (
            <div className="border-t border-slate-200 pt-3 space-y-1">
              <div className="flex items-center gap-1.5 px-2 text-[10px] font-bold uppercase tracking-wider text-amber-700">
                <Lock className="h-3 w-3" aria-hidden="true" />
                <span>{t('nav.restrictedAdmin')}</span>
              </div>
              {restrictedAdminItems.map((item) => {
                const isActive = route === item.route;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onNavigate(item.route, item.subTab);
                      onClose();
                    }}
                    className={`flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium cursor-pointer ${
                      isActive
                        ? 'bg-[#0F2942] text-white'
                        : 'text-slate-700 hover:bg-amber-50/70'
                    }`}
                  >
                    {renderNavIcon(item.iconKey)}
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {deviceSystemItems.length > 0 && (
            <div className="border-t border-slate-100 pt-2.5 space-y-1">
              <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {t('nav.systemStorage')}
              </div>
              {deviceSystemItems.map((item) => {
                const isActive = route === item.route;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onNavigate(item.route, item.subTab);
                      onClose();
                    }}
                    className={`flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium cursor-pointer ${
                      isActive
                        ? 'bg-[#0F2942] text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {renderNavIcon(item.iconKey)}
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </nav>

        <div className="border-t border-slate-200 p-3 text-xs">
          <div className="font-semibold text-[#0F2942] truncate">{currentUser.name}</div>
          <div className="text-[11px] text-slate-500 truncate">{roleProfile.label}</div>
          <button
            type="button"
            onClick={() => {
              onNavigate('profile');
              onClose();
            }}
            className="mt-1.5 text-xs font-semibold text-[#15803D] hover:underline cursor-pointer"
          >
            {t('nav.roleMatrix')}
          </button>
        </div>
      </div>
    </div>
  );
};
