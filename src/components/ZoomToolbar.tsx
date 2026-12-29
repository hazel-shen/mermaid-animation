import React from 'react';
import { useTranslation } from 'react-i18next';
import { ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';

interface ZoomToolbarProps {
  scale: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  onActualSize: () => void;
  /** Renders inline (no absolute positioning) */
  inline?: boolean;
  /** Compact mode: only scale% + fit button */
  compact?: boolean;
}

export const ZoomToolbar: React.FC<ZoomToolbarProps> = ({ scale, onZoomIn, onZoomOut, onFit, onActualSize, inline, compact }) => {
  const { t } = useTranslation();

  return (
    <div className={`[--spacing:0.375rem] flex flex-col items-center gap-0 bg-white/90 backdrop-blur border border-gray-200 rounded-md shadow-sm px-px py-1 touch-none select-none ${inline ? '' : 'absolute bottom-3 right-3 z-20'}`}>
      <button
        type="button"
        onClick={onActualSize}
        title={t('zoom.actualSize')}
        aria-label={t('zoom.actualSize')}
        className="text-xs font-mono text-slate-600 h-6 px-0.5 rounded hover:bg-gray-100 tabular-nums"
      >
        {Math.round(scale * 100)}%
      </button>
      {!compact && (
        <>
          <div className="h-px w-2.5 bg-gray-200" />
          <button
            onClick={onZoomOut}
            className="w-5 h-5 rounded flex items-center justify-center hover:bg-gray-100 active:scale-90 transition-all text-slate-500"
            title={t('zoom.zoomOut')}
          >
            <ZoomOut size={13} />
          </button>
          <button
            onClick={onZoomIn}
            className="w-5 h-5 rounded flex items-center justify-center hover:bg-gray-100 active:scale-90 transition-all text-slate-500"
            title={t('zoom.zoomIn')}
          >
            <ZoomIn size={13} />
          </button>
        </>
      )}
      <div className="h-px w-2.5 bg-gray-200" />
      <button
        onClick={onFit}
        className="w-5 h-5 rounded flex items-center justify-center hover:bg-gray-100 active:scale-90 transition-all text-slate-500"
        title={t('zoom.fit')}
      >
        <Maximize2 size={13} />
      </button>
    </div>
  );
};
