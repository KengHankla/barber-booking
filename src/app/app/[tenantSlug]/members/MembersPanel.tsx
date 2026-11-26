'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type FormEvent } from 'react';
import { TextField } from '@/components/ui/TextField';
import ui from '@/components/ui/ui.module.css';
import { th } from '@/i18n/th';
import type { ActionResult } from '@/lib/errors';
import type { MemberRole } from '@/server/modules/memberships/schema';
import styles from './members.module.css';
import {
  changeMemberRoleAction,
  inviteMemberAction,
  removeMemberAction,
  revokeInvitationAction,
} from './actions';

interface Member {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  role: MemberRole;
}

interface Invitation {
  id: string;
  email: string;
  role: MemberRole;
  expired: boolean;
  expiresInDays: number;
  token: string;
}

type Notice = { kind: 'success' | 'error'; text: string } | null;

const t = th.members;

function CopyButton({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={ui.secondary}
      onClick={async () => {
        await navigator.clipboard.writeText(`${window.location.origin}${path}`);
        setCopied(true);
        setTimeout(() => setCopied(false), 3000);
      }}
    >
      {copied ? `✓ ${t.copied}` : t.copyLink}
    </button>
  );
}

export function MembersPanel(props: {
  slug: string;
  currentUserId: string;
  members: Member[];
  invitations: Invitation[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<Notice>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<MemberRole>('staff');
  const [emailError, setEmailError] = useState<string | undefined>();
  const [createdPath, setCreatedPath] = useState<string | null>(null);

  const run = <T,>(
    call: () => Promise<ActionResult<T>>,
    onOk: (data: T) => void,
    onFail?: (result: Extract<ActionResult<T>, { ok: false }>) => void,
  ) =>
    startTransition(async () => {
      const result = await call();
      if (result.ok) {
        onOk(result.data);
        router.refresh();
      } else {
        setNotice({ kind: 'error', text: result.error.message });
        onFail?.(result);
      }
    });

  const onInvite = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    setEmailError(undefined);
    setCreatedPath(null);
    run(
      () => inviteMemberAction(props.slug, { email, role }),
      (data) => {
        setCreatedPath(data.path);
        setEmail('');
        setNotice({ kind: 'success', text: t.inviteCreated });
      },
      (failure) => {
        const field = failure.error.fields?.email;
        if (field) {
          setEmailError(field);
          setNotice(null);
          document.getElementById('invite-email')?.focus();
        }
      },
    );
  };

  const onRoleChange = (member: Member, next: MemberRole) => {
    if (next === member.role) return;
    if (next === 'owner' && !window.confirm(t.promoteConfirm)) return;
    run(
      () => changeMemberRoleAction(props.slug, { membershipId: member.membershipId, role: next }),
      () => setNotice({ kind: 'success', text: t.roleChanged }),
    );
  };

  const onRemove = (member: Member) => {
    if (!window.confirm(t.removeConfirm(member.name))) return;
    run(
      () => removeMemberAction(props.slug, { membershipId: member.membershipId }),
      () => setNotice({ kind: 'success', text: t.removed }),
    );
  };

  const onRevoke = (invitation: Invitation) => {
    if (!window.confirm(t.revokeConfirm)) return;
    run(
      () => revokeInvitationAction(props.slug, { invitationId: invitation.id }),
      () => setNotice({ kind: 'success', text: t.revoked }),
    );
  };

  return (
    <div className={styles.stack} aria-busy={pending}>
      <h1 className={styles.title}>{t.title}</h1>

      <div aria-live="polite">
        {notice && (
          <div
            role={notice.kind === 'error' ? 'alert' : 'status'}
            className={notice.kind === 'error' ? ui.danger : ui.successAlert}
          >
            {notice.text}
          </div>
        )}
      </div>

      <section aria-labelledby="members-heading" className={styles.section}>
        <h2 id="members-heading" className={styles.heading}>
          {t.membersHeading}
        </h2>
        {props.members.length === 1 && <p className={styles.meta}>{t.alone}</p>}
        <ul className={styles.list}>
          {props.members.map((member) => {
            const isMe = member.userId === props.currentUserId;
            return (
              <li key={member.membershipId} className={styles.row}>
                <div className={styles.who}>
                  <span className={styles.name}>
                    {member.name} {isMe && <span className={styles.meta}>{t.you}</span>}
                  </span>
                  <span className={styles.meta}>{member.email}</span>
                </div>
                <div className={styles.actions}>
                  <label className={styles.inlineLabel}>
                    <span className={styles.srOnly}>
                      {t.changeRole} {member.name}
                    </span>
                    <select
                      className={styles.select}
                      value={member.role}
                      disabled={pending}
                      onChange={(e) => onRoleChange(member, e.target.value as MemberRole)}
                    >
                      <option value="staff">{th.app.roles.staff}</option>
                      <option value="owner">{th.app.roles.owner}</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    className={ui.secondary}
                    disabled={pending}
                    onClick={() => onRemove(member)}
                  >
                    {t.remove}
                    <span className={styles.srOnly}> {member.name}</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="invite-heading" className={styles.section}>
        <h2 id="invite-heading" className={styles.heading}>
          {t.inviteHeading}
        </h2>
        <p className={styles.meta}>{t.inviteHelp}</p>
        <form className={styles.form} onSubmit={onInvite} noValidate>
          <TextField
            id="invite-email"
            name="email"
            type="email"
            label={t.inviteEmail}
            required
            autoComplete="off"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={emailError}
          />
          <div className={ui.field}>
            <label htmlFor="invite-role" className={ui.label}>
              {t.inviteRole}
            </label>
            <select
              id="invite-role"
              className={styles.select}
              value={role}
              onChange={(e) => setRole(e.target.value as MemberRole)}
            >
              <option value="staff">{th.app.roles.staff}</option>
              <option value="owner">{th.app.roles.owner}</option>
            </select>
          </div>
          <button type="submit" className={ui.primary} aria-disabled={pending}>
            {pending ? t.inviteSubmitting : t.inviteSubmit}
          </button>
        </form>
        {createdPath && (
          <div className={styles.created}>
            <code className={styles.link}>{createdPath}</code>
            <CopyButton path={createdPath} />
          </div>
        )}
      </section>

      <section aria-labelledby="invitations-heading" className={styles.section}>
        <h2 id="invitations-heading" className={styles.heading}>
          {t.invitationsHeading}
        </h2>
        {props.invitations.length === 0 ? (
          <p className={styles.meta}>{t.noInvitations}</p>
        ) : (
          <ul className={styles.list}>
            {props.invitations.map((inv) => (
              <li key={inv.id} className={styles.row}>
                <div className={styles.who}>
                  <span className={styles.name}>{inv.email}</span>
                  <span className={styles.meta}>
                    {th.app.roles[inv.role]} ·{' '}
                    {inv.expired ? t.expired : `${t.pending} - ${t.expiresIn(inv.expiresInDays)}`}
                  </span>
                </div>
                <div className={styles.actions}>
                  {!inv.expired && <CopyButton path={`/invite/${inv.token}`} />}
                  <button
                    type="button"
                    className={ui.secondary}
                    disabled={pending}
                    onClick={() => onRevoke(inv)}
                  >
                    {t.revoke}
                    <span className={styles.srOnly}> {inv.email}</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
