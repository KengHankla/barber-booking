'use client';

import { Alert, type FormProps } from 'antd';
import { th } from '@/i18n/th';
import type { ActionNotice } from './action-errors';

/**
 * Shared antd form pieces for the dashboard (ADR-0008 guide). Use these instead of rebuilding
 * the a11y details per page.
 */

/** Required fields say "(จำเป็น)" in text, not only an asterisk (design-tokens.md section 5). */
export const requiredMark: FormProps['requiredMark'] = (label, { required }) => (
  <>
    {label}
    {required && <span className="form-required-mark">{th.common.required}</span>}
  </>
);

/**
 * Live region for the result of a Server Action: success is a polite status, errors are an
 * alert. Always rendered (empty when there is no notice) so screen readers pick up changes.
 */
export function ActionNoticeArea({ notice }: { notice: ActionNotice }) {
  return (
    <div aria-live="polite">
      {notice && (
        <Alert
          role={notice.kind === 'error' ? 'alert' : 'status'}
          type={notice.kind}
          showIcon
          title={notice.text}
          description={
            notice.details && notice.details.length > 0 ? (
              <ul className="form-notice-list">
                {notice.details.map((detail) => (
                  <li key={detail}>{detail}</li>
                ))}
              </ul>
            ) : undefined
          }
        />
      )}
    </div>
  );
}
