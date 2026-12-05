import React, { useCallback, useId, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { EASE_OUT } from './motion';

// Manually navigated carousel (no autoplay). Arrow buttons, dot pagination, keyboard arrows
// and touch swipe. Each slide: { id, title, eyebrow?, icon?, content }.
export function Carousel({ slides = [], title, subtitle, className = '' }) {
  const [[index, dir], setState] = useState([0, 1]);
  const regionId = useId();
  const count = slides.length;

  const go = useCallback(
    (next, direction) => {
      if (!count) return;
      setState([(next + count) % count, direction]);
    },
    [count]
  );
  const prev = () => go(index - 1, -1);
  const next = () => go(index + 1, 1);

  if (!count) return null;
  const slide = slides[Math.min(index, count - 1)];
  const Icon = slide.icon;

  return (
    <section
      aria-roledescription="carousel"
      aria-label={title || 'Insights'}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') prev();
        if (e.key === 'ArrowRight') next();
      }}
      className={`flex flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-card ${className}`}
    >
      <header className="flex items-center justify-between gap-4 border-b border-line px-5 py-3.5">
        <div className="min-w-0">
          {title && <h3 className="truncate text-sm font-semibold tracking-tight text-ink">{title}</h3>}
          {subtitle && <p className="mt-0.5 text-xs text-ink-3">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="mr-1 hidden text-2xs tabular text-ink-3 sm:inline">
            {index + 1} / {count}
          </span>
          <NavButton onClick={prev} label="Previous insight" controls={regionId}>
            <ChevronLeft className="h-4 w-4" />
          </NavButton>
          <NavButton onClick={next} label="Next insight" controls={regionId}>
            <ChevronRight className="h-4 w-4" />
          </NavButton>
        </div>
      </header>

      <div id={regionId} aria-live="polite" className="relative min-h-[15rem] flex-1 overflow-hidden">
        <AnimatePresence initial={false} custom={dir} mode="popLayout">
          <motion.div
            key={slide.id}
            custom={dir}
            role="group"
            aria-roledescription="slide"
            aria-label={`${index + 1} of ${count}: ${slide.title}`}
            variants={{
              enter: (d) => ({ opacity: 0, x: d * 40 }),
              center: { opacity: 1, x: 0, transition: { duration: 0.32, ease: EASE_OUT } },
              exit: (d) => ({ opacity: 0, x: d * -40, transition: { duration: 0.18, ease: 'easeIn' } }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.18}
            onDragEnd={(_, info) => {
              if (info.offset.x < -60) next();
              else if (info.offset.x > 60) prev();
            }}
            className="h-full cursor-grab p-5 active:cursor-grabbing"
          >
            <div className="mb-4 flex items-center gap-2.5">
              {Icon && (
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent-soft text-accent">
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              )}
              <div className="min-w-0">
                {slide.eyebrow && <div className="eyebrow">{slide.eyebrow}</div>}
                <div className="text-sm font-semibold text-ink">{slide.title}</div>
              </div>
            </div>
            {slide.content}
          </motion.div>
        </AnimatePresence>
      </div>

      <footer className="flex items-center justify-center gap-1.5 border-t border-line bg-subtle/40 py-2.5" role="tablist" aria-label="Choose insight">
        {slides.map((s, i) => {
          const active = i === index;
          return (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={active}
              aria-label={s.title}
              onClick={() => go(i, i > index ? 1 : -1)}
              className="group flex h-5 items-center px-0.5 focus-ring rounded"
            >
              <motion.span
                animate={{ width: active ? 20 : 6, opacity: active ? 1 : 0.5 }}
                transition={{ duration: 0.25, ease: EASE_OUT }}
                className={`block h-1.5 rounded-full ${active ? 'bg-accent' : 'bg-ink-3 group-hover:opacity-80'}`}
              />
            </button>
          );
        })}
      </footer>
    </section>
  );
}

function NavButton({ children, onClick, label, controls }) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-controls={controls}
      whileTap={{ scale: 0.92 }}
      className="flex h-7 w-7 items-center justify-center rounded-md border border-line bg-surface text-ink-2 shadow-xs transition-colors hover:border-line-strong hover:bg-subtle hover:text-ink focus-ring"
    >
      {children}
    </motion.button>
  );
}
