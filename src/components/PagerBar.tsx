import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface Props {
  page: number;
  totalPages: number;
  onPage: (p: number) => void;
  loading?: boolean;
}

const PagerBar: React.FC<Props> = ({ page, totalPages, onPage, loading }) => {
  if (totalPages <= 1) return null;
  const go = (p: number) => onPage(Math.max(1, Math.min(totalPages, p)));
  // Window of pages around current
  const pages: (number | '…')[] = [];
  const add = (n: number | '…') => pages.push(n);
  add(1);
  if (page > 3) add('…');
  for (let p = Math.max(2, page - 1); p <= Math.min(totalPages - 1, page + 1); p++) add(p);
  if (page < totalPages - 2) add('…');
  if (totalPages > 1) add(totalPages);

  return (
    <div className="flex items-center justify-center gap-1 mt-4 select-none">
      <button
        onClick={() => go(page - 1)} disabled={loading || page <= 1}
        className="px-2 py-1.5 rounded text-xs disabled:opacity-30 transition-colors hover:bg-white/5"
        style={{ color: '#00BBFF', border: '1px solid #00BBFF22' }}>
        <ChevronLeft className="w-4 h-4" />
      </button>
      {pages.map((p, i) => p === '…' ? (
        <span key={`e${i}`} className="px-2 text-xs" style={{ color: '#445' }}>…</span>
      ) : (
        <button
          key={p}
          onClick={() => go(p)} disabled={loading || p === page}
          className="min-w-8 px-2 py-1 rounded text-xs font-bold transition-colors"
          style={{
            background: p === page ? 'linear-gradient(135deg, #00BBFF, #0077AA)' : 'transparent',
            color: p === page ? '#FFF' : '#889',
            border: `1px solid ${p === page ? '#00BBFF' : '#222'}`,
          }}>
          {p}
        </button>
      ))}
      <button
        onClick={() => go(page + 1)} disabled={loading || page >= totalPages}
        className="px-2 py-1.5 rounded text-xs disabled:opacity-30 transition-colors hover:bg-white/5"
        style={{ color: '#00BBFF', border: '1px solid #00BBFF22' }}>
        <ChevronRight className="w-4 h-4" />
      </button>
      <span className="ml-3 text-[10px] font-mono" style={{ color: '#556' }}>{page}/{totalPages}</span>
    </div>
  );
};

export default PagerBar;
