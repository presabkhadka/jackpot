'use client';

import { useEffect, useRef, useState } from 'react';
import { Coins, LogOut, Plus, Settings, Volume2, VolumeX } from 'lucide-react';
import { BrandMark } from '@/components/game/Symbol';
import { CreditCounter } from '@/components/game/CreditCounter';
import { initials } from '@/lib/format';
import { useSound } from '@/app/providers';

interface Props {
  username: string | undefined;
  balance: number | undefined;
  celebrating: boolean;
  onLogout: () => void;
  /** Opens the credit store; undefined hides the button. */
  onBuyCredits?: () => void;
}

export function ArcadeHeader({ username, balance, celebrating, onLogout, onBuyCredits }: Props) {
  const { enabled, toggle } = useSound();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [menuOpen]);

  const iconButton =
    'inline-flex h-8 w-8 items-center justify-center rounded border border-outline-variant bg-surface-container-high text-on-surface transition-colors duration-150 hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:h-9 sm:w-9';

  return (
    <header className="w-full border-b border-primary/30 bg-[#1c0d05]/75 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-gutter-md px-gutter-md py-3 sm:px-gutter-lg">
        <div className="flex items-center gap-gutter-sm sm:gap-gutter-md">
          <div className="flex h-8 w-8 items-center justify-center rounded border border-primary bg-surface-container-lowest sm:h-10 sm:w-10">
            <BrandMark className="h-5 w-5 sm:h-6 sm:w-6" />
          </div>
          <div className="flex flex-col gap-gutter-xs">
            <span className="gold-text whitespace-nowrap font-label text-label-sm tracking-wider">FRUIT MACHINE</span>
            <span className="whitespace-nowrap font-body text-mono-sm tracking-wide text-on-surface-variant">
              <span className="hidden sm:inline">CLASSIC </span>ARCADE EDITION
            </span>
          </div>
        </div>

        <div className="flex items-center gap-gutter-sm sm:gap-gutter-md">
          <div
            className={`flex items-center gap-1.5 rounded border bg-surface-container-lowest px-2.5 py-1 sm:gap-gutter-sm sm:px-3 sm:py-1.5 ${celebrating ? 'border-success' : 'border-primary'}`}
            aria-label="Credit balance"
          >
            <Coins className="h-4 w-4 text-primary sm:h-5 sm:w-5" aria-hidden="true" />
            <div className="flex items-baseline gap-1.5">
              {balance === undefined ? (
                <span className="font-mono text-mono-sm text-primary sm:text-mono-md">–</span>
              ) : (
                <CreditCounter value={balance} className="font-mono text-mono-sm font-bold text-primary sm:text-mono-md" />
              )}
              <span className={`font-label text-label-sm ${celebrating ? 'text-success' : 'text-secondary'}`}>CR</span>
            </div>
            {onBuyCredits && (
              <button
                type="button"
                onClick={onBuyCredits}
                aria-label="Buy credits"
                className="mech-key -mr-1 ml-1 inline-flex h-6 items-center gap-1 rounded-md border border-[#ffb3a8] px-1.5 font-label text-[8px] text-white sm:h-7 sm:px-2 sm:text-[9px]"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                <span className="hidden sm:inline">BUY</span>
              </button>
            )}
          </div>

          {username && (
            <div className="hidden items-center gap-gutter-sm border-l border-outline-variant pl-2 sm:flex">
              <div className="flex h-9 w-9 items-center justify-center rounded border border-primary bg-surface-container-high text-primary" aria-hidden="true">
                <span className="font-label text-label-sm">{initials(username)}</span>
              </div>
              <span className="font-body text-label-lg text-on-surface">{username}</span>
            </div>
          )}

          <div className="flex items-center gap-gutter-sm">
            <button type="button" onClick={toggle} aria-label={enabled ? 'Mute arcade sound' : 'Unmute arcade sound'} aria-pressed={!enabled} className={iconButton}>
              {enabled ? <Volume2 className="h-4 w-4 sm:h-5 sm:w-5" /> : <VolumeX className="h-4 w-4 sm:h-5 sm:w-5" />}
            </button>
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                aria-label="Arcade settings"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                className={iconButton}
              >
                <Settings className="h-4 w-4 sm:h-5 sm:w-5" />
              </button>
              {menuOpen && (
                <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-48 rounded border border-outline-variant bg-surface-container p-1 shadow-xl shadow-black/60">
                  {username && <p className="border-b border-outline-variant px-3 py-2 font-body text-body-md text-on-surface-variant sm:hidden">{username}</p>}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={onLogout}
                    className="flex w-full items-center gap-2 rounded-sm px-3 py-2 text-left font-body text-label-lg text-on-surface hover:bg-surface-container-high hover:text-primary"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" /> Log out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
