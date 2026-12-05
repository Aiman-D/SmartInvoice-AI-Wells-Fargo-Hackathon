import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { Sidebar, SidebarContent } from './Sidebar';
import { Topbar } from './Topbar';
import { RoleRequestNotice } from './RoleRequestNotice';
import { backdrop, drawerLeft } from '../ui/motion';

// Workspace frame: dark sidebar (desktop), slide-in navigation drawer (mobile), sticky top bar.
export function AppShell({ children }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { activeTab } = useApp();

  // Close the drawer whenever the page changes (e.g. a role guard redirect)
  useEffect(() => setDrawerOpen(false), [activeTab]);

  useEffect(() => {
    if (!drawerOpen) return undefined;
    const onKey = (e) => e.key === 'Escape' && setDrawerOpen(false);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [drawerOpen]);

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      <Sidebar />

      <AnimatePresence>
        {drawerOpen && (
          <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
            <motion.div {...backdrop} className="absolute inset-0 bg-navy-950/60 backdrop-blur-[2px]" onClick={() => setDrawerOpen(false)} />
            <motion.aside {...drawerLeft} className="absolute inset-y-0 left-0 w-[min(18rem,85vw)] shadow-pop">
              <SidebarContent instance="mobile" onNavigate={() => setDrawerOpen(false)} />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close navigation"
                className="absolute right-3 top-4 rounded-md p-1.5 text-navy-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30"
              >
                <X className="h-4 w-4" />
              </button>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar onOpenMenu={() => setDrawerOpen(true)} />
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-24 pt-6 sm:px-6 md:px-8 md:pt-8">
          <RoleRequestNotice />
          {children}
        </main>
      </div>
    </div>
  );
}
