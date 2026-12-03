'use client';

import { App, Button, Form, Input, Select } from 'antd';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { ActionNoticeArea, requiredMark } from '@/components/admin/form-kit';
import { toFormFailure, type ActionNotice } from '@/components/admin/action-errors';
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

const t = th.members;

function CopyButton({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="default"
      onClick={async () => {
        await navigator.clipboard.writeText(`${window.location.origin}${path}`);
        setCopied(true);
        setTimeout(() => setCopied(false), 3000);
      }}
    >
      {copied ? `✓ ${t.copied}` : t.copyLink}
    </Button>
  );
}

export function MembersPanel(props: {
  slug: string;
  currentUserId: string;
  members: Member[];
  invitations: Invitation[];
}) {
  const router = useRouter();
  const { modal } = App.useApp();
  const [inviteForm] = Form.useForm<{ email: string; role: MemberRole }>();
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<ActionNotice>(null);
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
        setNotice(toFormFailure(result.error, [] as const, t.errorSummary).notice);
        onFail?.(result);
      }
    });

  const onInvite = (values: { email: string; role: MemberRole }) => {
    if (pending) return;
    setCreatedPath(null);
    run(
      () => inviteMemberAction(props.slug, values),
      (data) => {
        setCreatedPath(data.path);
        inviteForm.resetFields();
        setNotice({ kind: 'success', text: t.inviteCreated });
      },
      (failure) => {
        const failureForm = toFormFailure(
          failure.error,
          ['email', 'role'] as const,
          t.errorSummary,
        );
        inviteForm.setFields(failureForm.fields);
        setNotice(failureForm.notice);
        if (failureForm.firstField) inviteForm.focusField(failureForm.firstField);
      },
    );
  };

  const onRoleChange = (member: Member, next: MemberRole) => {
    if (next === member.role) return;
    if (next === 'owner') {
      modal.confirm({
        title: t.promoteConfirm,
        okText: th.common.confirm,
        cancelText: th.common.cancel,
        onOk: () =>
          run(
            () =>
              changeMemberRoleAction(props.slug, { membershipId: member.membershipId, role: next }),
            () => setNotice({ kind: 'success', text: t.roleChanged }),
          ),
      });
      return;
    }
    run(
      () => changeMemberRoleAction(props.slug, { membershipId: member.membershipId, role: next }),
      () => setNotice({ kind: 'success', text: t.roleChanged }),
    );
  };

  const onRemove = (member: Member) => {
    modal.confirm({
      title: t.removeConfirm(member.name),
      okText: th.common.confirm,
      cancelText: th.common.cancel,
      onOk: () =>
        run(
          () => removeMemberAction(props.slug, { membershipId: member.membershipId }),
          () => setNotice({ kind: 'success', text: t.removed }),
        ),
    });
  };

  const onRevoke = (invitation: Invitation) => {
    modal.confirm({
      title: t.revokeConfirm,
      okText: th.common.confirm,
      cancelText: th.common.cancel,
      onOk: () =>
        run(
          () => revokeInvitationAction(props.slug, { invitationId: invitation.id }),
          () => setNotice({ kind: 'success', text: t.revoked }),
        ),
    });
  };

  return (
    <div className={styles.stack} aria-busy={pending}>
      <h1 className={styles.title}>{t.title}</h1>

      <ActionNoticeArea notice={notice} />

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
                    <Select
                      aria-label={`${t.changeRole} ${member.name}`}
                      value={member.role}
                      disabled={pending}
                      onChange={(value: MemberRole) => onRoleChange(member, value)}
                      options={[
                        { value: 'staff', label: th.app.roles.staff },
                        { value: 'owner', label: th.app.roles.owner },
                      ]}
                    />
                  </label>
                  <Button disabled={pending} onClick={() => onRemove(member)}>
                    {t.remove}
                    <span className={styles.srOnly}> {member.name}</span>
                  </Button>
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
        <Form
          form={inviteForm}
          className={styles.form}
          layout="vertical"
          requiredMark={requiredMark}
          onFinish={onInvite}
        >
          <Form.Item
            name="email"
            label={t.inviteEmail}
            required
            rules={[{ required: true }, { type: 'email' }]}
          >
            <Input id="invite-email" autoComplete="off" inputMode="email" />
          </Form.Item>
          <Form.Item name="role" label={t.inviteRole} required>
            <Select
              options={[
                { value: 'staff', label: th.app.roles.staff },
                { value: 'owner', label: th.app.roles.owner },
              ]}
            />
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={pending}>
            {pending ? t.inviteSubmitting : t.inviteSubmit}
          </Button>
        </Form>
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
                  <Button disabled={pending} onClick={() => onRevoke(inv)}>
                    {t.revoke}
                    <span className={styles.srOnly}> {inv.email}</span>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
