import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Compass,
  X,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Minimize2,
  Maximize2,
  Sparkles,
  ExternalLink,
} from 'lucide-react';

export interface TourStepDef {
  id: string;
  title: string;
  badge: string;
  resolveRoute: (sampleClientId?: string) => string;
  description: string;
  tryItTip: string;
  adminOnly?: boolean;
}

export const INTERACTIVE_TOUR_STEPS: TourStepDef[] = [
  {
    id: 'dashboard',
    badge: 'Paso 1 · Inicio',
    title: 'Panel Ejecutivo de la Consultora',
    resolveRoute: () => '/',
    description:
      'Aquí tenés la vista global de tu cartera de PyMEs: avance general de diagnósticos, sesiones recientes y accesos directos a cada empresa.',
    tryItTip:
      'Probá usar el buscador rápido (Ctrl + K) desde la barra superior para saltar al instante a cualquier cliente o módulo.',
  },
  {
    id: 'clients',
    badge: 'Paso 2 · Cartera',
    title: 'Cartera de Clientes y Alta de Empresas',
    resolveRoute: () => '/clients',
    description:
      'Administrá todas las empresas activas, asigná su Código de Proyecto GS (ej. 26-028), configurá su código de acceso al Portal Cliente y abrí su Expediente 360°.',
    tryItTip:
      'Hacé clic en cualquier empresa de la lista (o creá una nueva) para entrar a su espacio de trabajo completo.',
  },
  {
    id: 'expediente',
    badge: 'Paso 3 · Expediente 360°',
    title: 'Diagnóstico 360°, OMV e Informes Oficiales',
    resolveRoute: (clientId) => (clientId ? `/clients/${clientId}` : '/clients'),
    description:
      'Dentro del cliente trabajás las Etapas 0 a 4: Relevamiento, Kickoff/OMV, Diagnóstico de 11 áreas (103 preguntas) con validación QA, Matrices IME/IRE y Master Plan.',
    tryItTip:
      'En la pestaña de Diagnóstico podés descargar con 1 clic: Informe Ejecutivo (.PDF), Formulario 360° Rev10 (.DOCX), Informe OMV (.DOCX/.PDF) y Excel.',
  },
  {
    id: 'meetings',
    badge: 'Paso 4 · Sesiones y Audios',
    title: 'Grabación Blindada, Subida de Audios y Minutas',
    resolveRoute: (clientId) => (clientId ? `/clients/${clientId}/meetings` : '/meetings'),
    description:
      'Grabá reuniones en vivo (con envío continuo cada 20s a Supabase para no perder nunca información) o subí audios .m4a para transcripción y extracción automática con IA.',
    tryItTip:
      'Desde cada sesión procesada podés revisar/editar la transcripción y descargar la Minuta Oficial en Word (.DOCX) y PDF.',
  },
  {
    id: 'settings',
    badge: 'Paso 5 · Motor IA & Tokens',
    title: 'Centro de Prompts IA, Claude/GPT-5.5 y Tokens',
    resolveRoute: () => '/settings',
    description:
      'Elegí el motor activo (OpenAI GPT-5.5 o Anthropic Claude con tu API Key), auditá el gasto exacto de cada token en el Contabilizador y editá los 6 Prompts con historial de versiones y rollback.',
    tryItTip:
      'Tocá la barra "Contabilizador de Tokens IA" para ver el desglose completo, o desplegá cualquier sección tocando su título.',
  },
  {
    id: 'users',
    badge: 'Paso 6 · Administración',
    title: 'Equipo Consultor y Usuarios del Panel',
    resolveRoute: () => '/users',
    description:
      'Exclusivo para Administradores: creá cuentas para nuevos consultores, cambiá roles (Admin / Consultor GS), restablecé contraseñas y revocá accesos.',
    tryItTip:
      'Las credenciales generadas quedan activas al instante y podés copiarlas en 1 clic para enviarlas al consultor.',
    adminOnly: true,
  },
  {
    id: 'knowledge',
    badge: 'Paso Final · Soporte',
    title: 'Manuales, Protocolos y Asistente Growy IA',
    resolveRoute: () => '/knowledge',
    description:
      'Siempre podés volver aquí para consultar los manuales por rol, descargar la presentación oficial o relanzar este tutorial interactivo cuando incorpores un nuevo consultor.',
    tryItTip:
      '¡Recorrido completado! También tenés a Growy IA en la esquina inferior derecha para resolver dudas en cualquier pantalla.',
  },
];

const STORAGE_KEY = 'gs_interactive_tour_step_v1';

export function startInteractiveTour(stepIndex = 0): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, String(stepIndex));
  } catch {
    // ignore
  }
  window.dispatchEvent(new CustomEvent('gs:start-interactive-tour', { detail: { stepIndex } }));
}

interface InteractiveSystemTourProps {
  isAdmin?: boolean;
  sampleClientId?: string;
}

export const InteractiveSystemTour: React.FC<InteractiveSystemTourProps> = ({
  isAdmin = false,
  sampleClientId,
}) => {
  const navigate = useNavigate();
  const location = useLocation();

  const visibleSteps = useMemo(
    () => INTERACTIVE_TOUR_STEPS.filter((s) => !s.adminOnly || isAdmin),
    [isAdmin]
  );

  const [activeIndex, setActiveIndex] = useState<number | null>(() => {
    try {
      const saved = sessionStorage.getItem(STORAGE_KEY);
      if (saved !== null) {
        const parsed = Number(saved);
        if (!Number.isNaN(parsed) && parsed >= 0) return parsed;
      }
    } catch {
      // ignore
    }
    return null;
  });
  const [minimized, setMinimized] = useState(false);

  const goToStep = (idx: number) => {
    const clamped = Math.max(0, Math.min(visibleSteps.length - 1, idx));
    setActiveIndex(clamped);
    setMinimized(false);
    try {
      sessionStorage.setItem(STORAGE_KEY, String(clamped));
    } catch {
      // ignore
    }
    const targetRoute = visibleSteps[clamped]?.resolveRoute(sampleClientId);
    if (targetRoute && location.pathname !== targetRoute) {
      navigate(targetRoute);
    }
  };

  const closeTour = () => {
    setActiveIndex(null);
    setMinimized(false);
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const onStart = (e: Event) => {
      const detail = (e as CustomEvent<{ stepIndex?: number }>).detail;
      const requested = typeof detail?.stepIndex === 'number' ? detail.stepIndex : 0;
      goToStep(requested);
    };
    window.addEventListener('gs:start-interactive-tour', onStart);
    return () => window.removeEventListener('gs:start-interactive-tour', onStart);
  }, [visibleSteps, sampleClientId, location.pathname]);

  if (activeIndex === null) return null;

  const currentStep = visibleSteps[activeIndex] || visibleSteps[0];
  const expectedRoute = currentStep.resolveRoute(sampleClientId);
  const isLast = activeIndex === visibleSteps.length - 1;
  const progressPct = Math.round(((activeIndex + 1) / visibleSteps.length) * 100);

  if (minimized) {
    return (
      <div className="fixed bottom-5 left-5 z-50">
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="flex items-center gap-2.5 px-4 py-2.5 rounded-full bg-[#17324D] hover:bg-[#0D9488] text-white text-xs font-bold shadow-xl border border-white/15 transition-all cursor-pointer"
        >
          <Compass className="w-4 h-4 text-[#5EEAD4]" />
          <span>
            Tutorial Interactivo ({activeIndex + 1}/{visibleSteps.length})
          </span>
          <Maximize2 className="w-3.5 h-3.5 opacity-80" />
        </button>
      </div>
    );
  }

  return (
    <div className="fixed bottom-5 left-5 z-50 w-[360px] max-w-[calc(100vw-2.5rem)] bg-white rounded-2xl border border-[#17324D]/25 shadow-2xl overflow-hidden">
      {/* Top Navy Header */}
      <div className="bg-[#17324D] text-white px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Compass className="w-4 h-4 text-[#5EEAD4] shrink-0" />
          <span className="text-[11px] font-bold tracking-wide truncate">
            TUTORIAL INTERACTIVO · {activeIndex + 1} DE {visibleSteps.length}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setMinimized(true)}
            className="p-1 rounded hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
            title="Minimizar tutorial"
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={closeTour}
            className="p-1 rounded hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
            title="Cerrar tutorial"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="w-full h-1 bg-slate-100">
        <div
          className="h-full bg-gradient-to-r from-[#17324D] to-[#0D9488] transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Body */}
      <div className="p-4 space-y-3">
        <div>
          <span className="inline-block px-2 py-0.5 rounded-full bg-[#EDF3F8] text-[#17324D] text-[10px] font-bold">
            {currentStep.badge}
          </span>
          <h3 className="font-display text-sm font-bold text-slate-900 mt-1.5">
            {currentStep.title}
          </h3>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
            {currentStep.description}
          </p>
        </div>

        <div className="p-2.5 rounded-xl bg-teal-50/80 border border-teal-200/80 text-[11px] text-teal-900 flex items-start gap-2 leading-snug">
          <Sparkles className="w-3.5 h-3.5 text-[#0D9488] shrink-0 mt-0.5" />
          <span>{currentStep.tryItTip}</span>
        </div>

        {location.pathname !== expectedRoute && (
          <button
            type="button"
            onClick={() => navigate(expectedRoute)}
            className="w-full py-1.5 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-[#17324D] text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Volver a la pantalla de este paso
          </button>
        )}

        {/* Step Dots */}
        <div className="flex items-center justify-center gap-1.5 pt-1">
          {visibleSteps.map((st, idx) => (
            <button
              key={st.id}
              type="button"
              onClick={() => goToStep(idx)}
              title={st.title}
              className={`h-2 rounded-full transition-all cursor-pointer ${
                idx === activeIndex
                  ? 'w-6 bg-[#0D9488]'
                  : idx < activeIndex
                  ? 'w-2 bg-[#17324D]/60'
                  : 'w-2 bg-slate-200 hover:bg-slate-300'
              }`}
            />
          ))}
        </div>

        {/* Navigation Footer */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            disabled={activeIndex === 0}
            onClick={() => goToStep(activeIndex - 1)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Anterior
          </button>

          {isLast ? (
            <button
              type="button"
              onClick={closeTour}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Finalizar Tutorial
            </button>
          ) : (
            <button
              type="button"
              onClick={() => goToStep(activeIndex + 1)}
              className="px-4 py-1.5 rounded-lg bg-[#17324D] hover:bg-[#0D9488] text-white text-xs font-bold flex items-center gap-1 cursor-pointer shadow-xs"
            >
              Siguiente <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default InteractiveSystemTour;
