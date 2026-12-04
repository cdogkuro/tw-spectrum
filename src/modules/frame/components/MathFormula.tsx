import React, { useEffect, useRef } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

interface MathProps {
  tex: string;
  className?: string;
}

export const MathInline: React.FC<MathProps> = ({ tex, className = '' }) => {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!ref.current) return;
    try {
      katex.render(tex, ref.current, {
        displayMode: false,
        throwOnError: false,
        strict: false,
      });
    } catch {
      ref.current.textContent = tex;
    }
  }, [tex]);

  return <span ref={ref} className={`inline-block align-middle ${className}`} />;
};

export const MathBlock: React.FC<MathProps> = ({ tex, className = '' }) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ref.current) return;
    try {
      katex.render(tex, ref.current, {
        displayMode: true,
        throwOnError: false,
        strict: false,
      });
    } catch {
      ref.current.textContent = tex;
    }
  }, [tex]);

  return (
    <div
      className={`overflow-x-auto py-1 text-slate-900 dark:text-slate-100 ${className}`}
    >
      <div ref={ref} className="inline-block min-w-full" />
    </div>
  );
};
