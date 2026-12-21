import { useRef } from 'react';
import { Box, Film } from 'lucide-react';

export type StudioTabId = 'escenario' | 'pistas' | 'exportar';

interface StudioHeaderProps {
  activeTab: StudioTabId;
  onSelectTab: (tab: StudioTabId) => void;
  onStartExport: () => void;
  onImportGlbFile: (file: File) => void;
  isExporting: boolean;
  isImportingGlb: boolean;
  hasProject: boolean;
}

export function StudioHeader({
  activeTab,
  onSelectTab,
  onStartExport,
  onImportGlbFile,
  isExporting,
  isImportingGlb,
  hasProject,
}: StudioHeaderProps) {
  const glbInputRef = useRef<HTMLInputElement | null>(null);

  const navItems: { id: StudioTabId; label: string }[] = [
    { id: 'escenario', label: 'Escenario' },
    { id: 'pistas', label: 'Pistas' },
    { id: 'exportar', label: 'Exportación' },
  ];

  const handleGlbChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      onImportGlbFile(file);
    }
  };

  return (
    <header className="w-full border-b border-white/10 bg-[#0C0E12]">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
        <a
          href="#top"
          className="font-display text-lg font-semibold tracking-tight text-[#F3F4F6] whitespace-nowrap shrink-0"
        >
          AutoMusic Video Studio
        </a>

        <nav
          aria-label="Secciones del estudio"
          className="hidden md:flex items-center gap-6"
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 pb-0.5 border-b ${
                  isActive
                    ? 'text-[#F3F4F6] border-amber-500'
                    : 'text-[#9CA3AF] border-transparent hover:text-[#F3F4F6]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <input
            ref={glbInputRef}
            type="file"
            accept=".glb"
            onChange={handleGlbChange}
            className="hidden"
            aria-label="Seleccionar modelo 3D GLB"
          />
          <button
            type="button"
            onClick={() => glbInputRef.current?.click()}
            disabled={isExporting || isImportingGlb}
            className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#14171E] px-3.5 py-2 text-sm font-medium text-[#F3F4F6] transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Box className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <span>{isImportingGlb ? 'Cargando .GLB...' : 'Importar .GLB'}</span>
          </button>

          <button
            type="button"
            onClick={onStartExport}
            disabled={!hasProject || isExporting}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-[#0C0E12] transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 whitespace-nowrap shrink-0"
          >
            <Film className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{isExporting ? 'Exportando...' : 'Exportar Video'}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
