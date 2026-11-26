'use client';

import { useState, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import { th } from '@/i18n/th';
import styles from './ui.module.css';

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  id: string;
  label: string;
  help?: ReactNode;
  error?: string;
  /** Shown under the input when there is no error (e.g. "ใช้ได้"). */
  status?: ReactNode;
  prefix?: string;
  ref?: Ref<HTMLInputElement>;
}

/**
 * Label above, helper and error tied with aria-describedby (design-tokens.md section 5).
 * Required fields show "(จำเป็น)" as text, not only an asterisk.
 */
export function TextField({
  id,
  label,
  help,
  error,
  status,
  prefix,
  required,
  ref,
  ...input
}: TextFieldProps) {
  const describedBy = [help && `${id}-help`, error && `${id}-error`, status && `${id}-status`]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
        {required && <span className={styles.required}>{th.common.required}</span>}
      </label>
      <div className={styles.inputRow}>
        {prefix && (
          <span className={styles.prefix} aria-hidden="true">
            {prefix}
          </span>
        )}
        <input
          {...input}
          ref={ref}
          id={id}
          name={input.name ?? id}
          required={required}
          aria-required={required || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={styles.input}
        />
      </div>
      {help && (
        <span id={`${id}-help`} className={styles.help}>
          {help}
        </span>
      )}
      {error && (
        <span id={`${id}-error`} className={styles.error}>
          <span aria-hidden="true">!</span>
          {error}
        </span>
      )}
      {!error && status && (
        <span id={`${id}-status`} className={styles.success} role="status">
          {status}
        </span>
      )}
    </div>
  );
}

/** Password field with a real show/hide button (screens.md A1/A2). */
export function PasswordField(props: Omit<TextFieldProps, 'type'>) {
  const [visible, setVisible] = useState(false);
  const { id, label, help, error, required, ref, ...input } = props;
  const describedBy = [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
        {required && <span className={styles.required}>{th.common.required}</span>}
      </label>
      <div className={styles.inputRow}>
        <input
          {...input}
          ref={ref}
          id={id}
          name={input.name ?? id}
          type={visible ? 'text' : 'password'}
          required={required}
          aria-required={required || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={styles.input}
        />
        <button
          type="button"
          className={styles.toggle}
          aria-controls={id}
          aria-pressed={visible}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? th.common.hidePassword : th.common.showPassword}
        </button>
      </div>
      {help && (
        <span id={`${id}-help`} className={styles.help}>
          {help}
        </span>
      )}
      {error && (
        <span id={`${id}-error`} className={styles.error}>
          <span aria-hidden="true">!</span>
          {error}
        </span>
      )}
    </div>
  );
}
