import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../lib/themeStore';

interface ThemeToggleProps {
  compact?: boolean;
  className?: string;
}

export function ThemeToggle({ compact = false, className = '' }: ThemeToggleProps) {
  const { isDark, toggleTheme } = useTheme();

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={isDark ? 'Cambiar a Modo Claro' : 'Cambiar a Modo Oscuro'}
      aria-label={isDark ? 'Cambiar a Modo Claro' : 'Cambiar a Modo Oscuro'}
      className={`inline-flex items-center justify-center gap-1.5 rounded-xl border transition-all cursor-pointer ${
        isDark
          ? 'bg-slate-800/90 hover:bg-slate-700/90 border-slate-700 text-amber-300'
          : 'bg-white/90 hover:bg-slate-100 border-slate-200/90 text-slate-600 hover:text-[#17324D]'
      } ${compact ? 'h-9 w-9 p-0' : 'px-2.5 py-1.5 text-xs font-semibold'} ${className}`}
    >
      {isDark ? (
        <Sun className="h-3.5 w-3.5 text-amber-300 shrink-0" />
      ) : (
        <Moon className="h-3.5 w-3.5 text-[#17324D] shrink-0" />
      )}
      {!compact && <span className="hidden xl:inline">{isDark ? 'Claro' : 'Oscuro'}</span>}
    </button>
  );
}
