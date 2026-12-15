import React, { useState } from 'react';
import { Bell, Lock, Menu, Search, Shield, X } from 'lucide-react';
import type { RouteKey, UserAccount } from '../../types/bqqu';
import { canAccessRoute } from '../../lib/permissions';
import { getRestrictedAdminNavItems, isTopBarDestinationActive, TOP_BAR_LINKS } from '../../lib/navigation';
import { useI18n, LANGUAGE_META, type SupportedLanguage } from '../../i18n';
import { IconButton, OfflineStatusIndicator } from '../ui';

const SEAL_IMAGE_SRC = '/src/assets/images/bqqu_institutional_seal_1797353263046.jpg';

export interface AppHeaderProps {
  route: RouteKey;
  currentUser: UserAccount;
  mobileMenuOpen: boolean;
  onToggleMobileMenu: () => void;
  onNavigate: (route: RouteKey, subTab?: string) => void;
  isOnline: boolean;
  lastSavedAt: number;
  activeAlertsCount: number;
  onLockSession?: () => void;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  route,
  currentUser,
  mobileMenuOpen,
  onToggleMobileMenu,
  onNavigate,
  isOnline,
  lastSavedAt,
  activeAlertsCount,
  onLockSession,
}) => {
  const { language, setLanguage, t } = useI18n();
  const { restrictedAdminItems } = getRestrictedAdminNavItems(currentUser);
  const firstAdminItem = restrictedAdminItems[0];
  const isAdminActive = restrictedAdminItems.some((item) => item.route === route);
  const [sealFailed, setSealFailed] = useState(false);

  return (
    <header className="bqqu-shell-surface sticky top-0 z-40 h-14 border-b pt-safe no-print shadow-[0_1px_0_rgba(15,41,66,0.04)]">
      <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-3 px-3 sm:px-6">
        {/* Zone 1: Mobile Drawer Toggle + Institutional Brand Wordmark */}
        <div className="flex items-center gap-2 shrink-0">
          <IconButton
            aria-label={mobileMenuOpen ? 'Close workspace navigation' : 'Open workspace navigation'}
            aria-expanded={mobileMenuOpen}
            onClick={onToggleMobileMenu}
            className="lg:hidden"
            size="sm"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
          </IconButton>

          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="flex items-center gap-2 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F2942] rounded-md px-1 py-0.5 whitespace-nowrap shrink-0"
          >
            {!sealFailed ? (
              <img
                src={SEAL_IMAGE_SRC}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                onError={() => setSealFailed(true)}
                className="h-7 w-7 rounded-full border border-slate-200 object-cover"
              />
            ) : (
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0F2942] text-xs font-bold tracking-tight text-white">
                BQ
              </span>
            )}
            <span className="text-sm sm:text-base lg:text-lg font-bold tracking-tight text-[#0F2942]">
              {t('app.name')}
            </span>
          </button>
        </div>

        {/* Zone 2: Five Primary Navigation Destinations (single line) */}
        <nav
          aria-label={t('nav.primarySectionsAria')}
          className="hidden md:flex items-center gap-3 lg:gap-6 text-xs lg:text-sm font-medium text-slate-600"
        >
          {TOP_BAR_LINKS.filter((l) => canAccessRoute(currentUser, l.route)).map((link) => {
            const isActive = isTopBarDestinationActive(link.route, route);
            return (
              <button
                key={link.destinationId}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onNavigate(link.route, link.subTab)}
                className={`relative py-1 whitespace-nowrap shrink-0 cursor-pointer rounded px-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F2942] ${
                  isActive
                    ? 'font-semibold text-[#0F2942]'
                    : 'text-slate-600 hover:text-[#0F2942]'
                }`}
              >
                {t(link.labelKey)}
                {isActive && (
                  <span
                    className="absolute inset-x-1 -bottom-[11px] lg:-bottom-[15px] h-0.5 rounded-full bg-[#15803D]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Offline Status + Language + Restricted Admin + Search/Alerts/Lock */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="hidden xl:block">
            <OfflineStatusIndicator
              isOnline={isOnline}
              lastSavedAt={lastSavedAt}
              onClick={() => onNavigate('storage')}
            />
          </div>

          <label htmlFor="header-lang-select" className="sr-only">
            {t('a11y.languageLabel')}
          </label>
          <select
            id="header-lang-select"
            aria-label={t('a11y.languageLabel')}
            value={language}
            onChange={(e) => setLanguage(e.target.value as SupportedLanguage)}
            className="hidden sm:inline-flex min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-[#0F2942] cursor-pointer hover:bg-slate-100"
          >
            {(Object.keys(LANGUAGE_META) as SupportedLanguage[]).map((code) => (
              <option key={code} value={code}>
                {LANGUAGE_META[code].shortLabel}
              </option>
            ))}
          </select>

          {firstAdminItem && (
            <button
              type="button"
              onClick={() => onNavigate(firstAdminItem.route, firstAdminItem.subTab)}
              title={t('nav.restrictedAdmin')}
              className={`hidden xl:inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                isAdminActive
                  ? 'border-[#0F2942] bg-[#0F2942] text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-[#0F2942]'
              }`}
            >
              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('nav.adminEntry')}</span>
            </button>
          )}

          <IconButton
            aria-label={t('nav.search')}
            size="sm"
            onClick={() => onNavigate('search')}
            className="hidden sm:inline-flex"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
          </IconButton>

          <div className="relative">
            <IconButton
              aria-label={`${t('nav.alerts')} (${activeAlertsCount})`}
              size="sm"
              onClick={() => onNavigate('notifications')}
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
            </IconButton>
            {activeAlertsCount > 0 && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-1 top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#15803D] px-1 font-mono text-[10px] font-bold text-white tabular-nums"
              >
                {activeAlertsCount > 9 ? '9+' : activeAlertsCount}
              </span>
            )}
          </div>

          {onLockSession && (
            <IconButton
              aria-label={t('nav.lockSession')}
              size="sm"
              onClick={onLockSession}
              title={t('nav.lockSession')}
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
            </IconButton>
          )}
        </div>
      </div>
    </header>
  );
};
