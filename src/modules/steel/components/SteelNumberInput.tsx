import React, { useEffect, useRef, useState } from 'react';

export interface SteelNumberInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value'> {
  value: number | string;
}

function normalizeNumericChars(raw: string): string {
  return raw
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[．。]/g, '.')
    .replace(/[－−–—]/g, '-')
    .replace(/[＋]/g, '+')
    .replace(/\s+/g, '');
}

const VALID_NUMERIC_DRAFT_RE = /^[+-]?\d*\.?\d*$/;

function isIncompleteNumericDraft(s: string): boolean {
  return s === '' || s === '-' || s === '+' || s === '.' || s === '-.' || s === '+.';
}

/**
 * Free-clearing numeric input for Module 07.
 * Allows users to completely clear the field, type negative signs or decimal points,
 * and type multi-digit numbers without immediate fallback/clamping snapping back mid-edit.
 */
export const SteelNumberInput: React.FC<SteelNumberInputProps> = ({
  value,
  onChange,
  onFocus,
  onBlur,
  onKeyDown,
  min,
  max,
  step,
  inputMode,
  ...rest
}) => {
  const formatPropValue = (v: number | string) =>
    v === '' || v === undefined || v === null || (typeof v === 'number' && !Number.isFinite(v))
      ? ''
      : String(v);

  const [text, setText] = useState<string>(() => formatPropValue(value));
  const isFocusedRef = useRef(false);

  useEffect(() => {
    if (!isFocusedRef.current) {
      setText(formatPropValue(value));
    }
  }, [value]);

  const allowNegative = min === undefined || min === '' || Number(min) < 0;
  const resolvedInputMode = inputMode ?? (allowNegative ? 'text' : 'decimal');

  const emitChangeWithText = (
    nextText: string,
    sourceEvent: React.ChangeEvent<HTMLInputElement> | React.KeyboardEvent<HTMLInputElement>
  ) => {
    if (!onChange) return;
    const syntheticTarget = { value: nextText } as HTMLInputElement;
    const syntheticEvent = {
      ...sourceEvent,
      target: syntheticTarget,
      currentTarget: syntheticTarget,
    } as unknown as React.ChangeEvent<HTMLInputElement>;
    onChange(syntheticEvent);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const normalized = normalizeNumericChars(e.target.value);
    if (!VALID_NUMERIC_DRAFT_RE.test(normalized)) {
      return;
    }
    if (!allowNegative && normalized.startsWith('-')) {
      return;
    }

    setText(normalized);

    if (isIncompleteNumericDraft(normalized)) {
      return;
    }

    const parsed = Number(normalized);
    if (Number.isFinite(parsed)) {
      if (normalized === e.target.value) {
        onChange?.(e);
      } else {
        emitChangeWithText(normalized, e);
      }
    }
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    isFocusedRef.current = true;
    onFocus?.(e);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    isFocusedRef.current = false;
    setText(formatPropValue(value));
    onBlur?.(e);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const stepNum = step !== undefined && step !== 'any' && Number(step) > 0 ? Number(step) : 1;
      const curNum = Number(text);
      const base = Number.isFinite(curNum) ? curNum : Number(value) || 0;
      const delta = e.key === 'ArrowUp' ? stepNum : -stepNum;
      let next = base + delta;
      if (min !== undefined && min !== '' && Number.isFinite(Number(min))) {
        next = Math.max(Number(min), next);
      }
      if (max !== undefined && max !== '' && Number.isFinite(Number(max))) {
        next = Math.min(Number(max), next);
      }
      // Avoid floating point noise like 0.30000000000000004
      const decimals = (String(stepNum).split('.')[1] || '').length;
      const nextStr = decimals > 0 ? Number(next.toFixed(decimals)).toString() : String(Math.round(next));
      setText(nextStr);
      emitChangeWithText(nextStr, e);
    } else if (e.key === 'Enter') {
      isFocusedRef.current = false;
      setText(formatPropValue(value));
      e.currentTarget.blur();
    }
    onKeyDown?.(e);
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode={resolvedInputMode}
      autoComplete="off"
      spellCheck={false}
      value={text}
      onChange={handleChange}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    />
  );
};
