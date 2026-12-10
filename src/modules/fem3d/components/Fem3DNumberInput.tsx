import React, { useEffect, useState } from 'react';

interface Fem3DNumberInputProps {
  value: number;
  onChange: (val: number) => void;
  min?: number;
  max?: number;
  integer?: boolean;
  decimals?: number;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
}

/**
 * 可完全清除輸入的工程數值輸入框：
 * 允許使用者在編輯過程中完全清空、輸入負號或小數點，於輸入有效數值或失焦時提交。
 */
export const Fem3DNumberInput: React.FC<Fem3DNumberInputProps> = ({
  value,
  onChange,
  min,
  max,
  integer = false,
  decimals,
  placeholder,
  className = '',
  ariaLabel,
  disabled = false,
}) => {
  const formatVal = (v: number): string => {
    if (!Number.isFinite(v)) return '0';
    if (decimals !== undefined) return Number(v.toFixed(decimals)).toString();
    return String(v);
  };

  const [focused, setFocused] = useState(false);
  const [raw, setRaw] = useState(() => formatVal(value));

  useEffect(() => {
    if (!focused) {
      setRaw(formatVal(value));
    }
  }, [value, focused]);

  const clampValue = (n: number): number => {
    let v = integer ? Math.round(n) : n;
    if (min !== undefined && v < min) v = min;
    if (max !== undefined && v > max) v = max;
    return v;
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const text = e.target.value;
    setRaw(text);
    const trimmed = text.trim();
    if (trimmed === '' || trimmed === '-' || trimmed === '.' || trimmed === '-.') {
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) {
      const withinMin = min === undefined || parsed >= min;
      const withinMax = max === undefined || parsed <= max;
      if (withinMin && withinMax) {
        onChange(integer ? Math.round(parsed) : parsed);
      }
    }
  };

  const commit = () => {
    setFocused(false);
    const trimmed = raw.trim();
    const parsed = Number(trimmed);
    if (trimmed === '' || !Number.isFinite(parsed)) {
      setRaw(formatVal(value));
      return;
    }
    const clamped = clampValue(parsed);
    onChange(clamped);
    setRaw(formatVal(clamped));
  };

  return (
    <input
      type="text"
      inputMode={integer ? 'numeric' : 'decimal'}
      value={raw}
      disabled={disabled}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onFocus={() => setFocused(true)}
      onChange={handleChange}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
      className={className}
    />
  );
};
