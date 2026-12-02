import React from 'react';

interface GrowLabsSplashProps {
  message?: string;
}

export const GrowLabsSplash: React.FC<GrowLabsSplashProps> = ({
  message = 'Preparando tu espacio de trabajo...',
}) => {
  return (
    <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-white">
      <div className="flex flex-col items-center gap-6 px-6 animate-fade-in">
        <div className="relative flex items-center justify-center">
          <div className="absolute -inset-6 rounded-full bg-[#0D9488]/10 blur-2xl animate-pulse" />
          <img
            src="/grow-logo-clean.png"
            alt="Grow Labs"
            className="relative h-24 sm:h-28 w-auto object-contain select-none"
          />
        </div>

        <div className="w-48 h-1.5 bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-[#17324D] via-[#0D9488] to-[#2DD4BF] rounded-full"
            style={{
              animation: 'growSplashBar 2s cubic-bezier(0.22, 1, 0.36, 1) forwards',
            }}
          />
        </div>

        <p className="text-xs font-medium tracking-wide text-slate-500">
          {message}
        </p>
      </div>

      <style>{`
        @keyframes growSplashBar {
          0% { width: 8%; }
          60% { width: 76%; }
          100% { width: 100%; }
        }
      `}</style>
    </div>
  );
};

export default GrowLabsSplash;
