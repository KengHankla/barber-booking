'use client';

import { App, Button, Checkbox, Input, Select } from 'antd';
import { useState, type FormEvent } from 'react';
import { NoticeArea, useActionRunner } from '@/components/admin/action-runner';
import { th } from '@/i18n/th';
import { STAFF_NAME_MAX_LENGTH } from '@/server/modules/catalog/schema';
import type { LinkableMember, StaffOverview, StaffRow } from '@/server/modules/catalog/service';
import styles from '@/app/app/manage.module.css';
import {
  createStaffAction,
  linkStaffUserAction,
  renameStaffAction,
  setStaffActiveAction,
  setStaffServicesAction,
} from './actions';

const t = th.staff;

type ServiceOption = StaffOverview['services'][number];
type Runner = ReturnType<typeof useActionRunner>;

function ServiceChoices(props: {
  idPrefix: string;
  services: ServiceOption[];
  selected: string[];
  onChange: (ids: string[]) => void;
  error?: string;
}) {
  if (props.services.length === 0) return <p className={styles.meta}>{t.noServices}</p>;
  const toggle = (id: string, on: boolean) =>
    props.onChange(on ? [...props.selected, id] : props.selected.filter((x) => x !== id));
  return (
    <fieldset
      className={styles.fieldset}
      aria-describedby={props.error && `${props.idPrefix}-error`}
    >
      <legend className={styles.legend}>{t.services}</legend>
      <div className={styles.choices}>
        {props.services.map((s) => (
          <label key={s.id} className={styles.choice}>
            <Checkbox
              checked={props.selected.includes(s.id)}
              onChange={(e) => toggle(s.id, e.target.checked)}
            />
            {s.name}
            {!s.active && <span className={styles.badgeMuted}>{th.services.inactive}</span>}
          </label>
        ))}
      </div>
      {props.error && (
        <span id={`${props.idPrefix}-error`} role="alert">
          {props.error}
        </span>
      )}
    </fieldset>
  );
}

function StaffCard(props: {
  slug: string;
  member: StaffRow;
  services: ServiceOption[];
  linkableMembers: LinkableMember[];
  runner: Runner;
}) {
  const { member, runner } = props;
  const { modal } = App.useApp();
  const { pending, run, setNotice } = runner;
  const [name, setName] = useState(member.displayName);
  const [nameError, setNameError] = useState<string>();
  const [serviceIds, setServiceIds] = useState(member.serviceIds);
  const [userId, setUserId] = useState(member.userId ?? '');
  const [userError, setUserError] = useState<string>();
  const id = `staff-${member.id}`;

  const onRename = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNameError(undefined);
    run(
      () => renameStaffAction(props.slug, { staffId: member.id, displayName: name }),
      () => setNotice({ kind: 'success', text: t.renamed }),
      (failure) => setNameError(failure.error.fields?.displayName),
    );
  };

  const onSaveServices = () =>
    run(
      () => setStaffServicesAction(props.slug, { staffId: member.id, serviceIds }),
      () => setNotice({ kind: 'success', text: t.servicesSaved }),
    );

  const onSaveAccount = () => {
    setUserError(undefined);
    const next = userId === '' ? null : userId;
    const save = () =>
      run(
        () => linkStaffUserAction(props.slug, { staffId: member.id, userId: next }),
        () => setNotice({ kind: 'success', text: next ? t.linked : t.unlinked }),
        (failure) => setUserError(failure.error.fields?.userId),
      );
    if (next === null && member.userId)
      modal.confirm({
        title: t.unlinkConfirm(member.userName ?? ''),
        okText: th.common.confirm,
        cancelText: th.common.cancel,
        onOk: save,
      });
    else save();
  };

  const onToggleActive = () => {
    const active = !member.active;
    const save = () =>
      run(
        () => setStaffActiveAction(props.slug, { staffId: member.id, active }),
        () => setNotice({ kind: 'success', text: active ? t.activated : t.deactivated }),
      );
    if (!active)
      modal.confirm({
        title: t.deactivateConfirm(member.displayName),
        okText: th.common.confirm,
        cancelText: th.common.cancel,
        onOk: save,
      });
    else save();
  };

  // Options: members not linked yet, plus the account linked to this provider now.
  const accountOptions = member.userId
    ? [
        { userId: member.userId, name: member.userName ?? '', email: member.userEmail ?? '' },
        ...props.linkableMembers,
      ]
    : props.linkableMembers;

  return (
    <li className={`${styles.card} ${member.active ? '' : styles.inactive}`}>
      <div className={styles.header}>
        <div className={styles.who}>
          <h3 className={styles.name}>{member.displayName}</h3>
          <span className={styles.actions}>
            <span className={styles.badgeMuted}>
              {member.userId ? t.linkedTo(member.userName ?? '') : t.noAccount}
            </span>
            {!member.active && <span className={styles.badgeMuted}>{t.inactiveBadge}</span>}
          </span>
        </div>
        <div className={styles.actions}>
          <Button href={`/app/${encodeURIComponent(props.slug)}/staff/${member.id}/schedule`}>
            {t.schedule}
            <span className={styles.srOnly}> {member.displayName}</span>
          </Button>
          <Button disabled={pending} onClick={onToggleActive}>
            {member.active ? t.deactivate : t.activate}
            <span className={styles.srOnly}> {member.displayName}</span>
          </Button>
        </div>
      </div>

      <form className={styles.inlineForm} onSubmit={onRename} noValidate>
        <label htmlFor={`${id}-name`}>
          {t.displayName}
          <Input
            id={`${id}-name`}
            required
            maxLength={STAFF_NAME_MAX_LENGTH}
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {nameError && <span role="alert">{nameError}</span>}
        </label>
        <Button htmlType="submit" aria-disabled={pending}>
          {t.rename}
        </Button>
      </form>

      <div className={styles.section}>
        <ServiceChoices
          idPrefix={`${id}-services`}
          services={props.services}
          selected={serviceIds}
          onChange={setServiceIds}
        />
        {props.services.length > 0 && serviceIds.length === 0 && (
          <p className={styles.meta}>{t.noServicesSelected}</p>
        )}
        {props.services.length > 0 && (
          <div>
            <Button disabled={pending} onClick={onSaveServices}>
              {t.saveServices}
            </Button>
          </div>
        )}
      </div>

      <div className={styles.inlineForm}>
        <div>
          <label htmlFor={`${id}-account`}>{t.account}</label>
          <Select
            id={`${id}-account`}
            value={userId}
            aria-label={t.account}
            onChange={setUserId}
            options={[
              { value: '', label: t.accountNone },
              ...accountOptions.map((m) => ({ value: m.userId, label: `${m.name} (${m.email})` })),
            ]}
          />
          <span id={`${id}-account-help`}>{t.accountHelp}</span>
          {userError && (
            <span id={`${id}-account-error`} role="alert">
              {userError}
            </span>
          )}
        </div>
        <Button disabled={pending || userId === (member.userId ?? '')} onClick={onSaveAccount}>
          {t.saveAccount}
        </Button>
      </div>
    </li>
  );
}

export function StaffPanel(props: { slug: string } & StaffOverview) {
  const runner = useActionRunner();
  const { pending, notice, setNotice, run } = runner;
  const [displayName, setDisplayName] = useState('');
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [nameError, setNameError] = useState<string>();
  const [servicesError, setServicesError] = useState<string>();

  const onAdd = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNameError(undefined);
    setServicesError(undefined);
    run(
      () => createStaffAction(props.slug, { displayName, serviceIds }),
      () => {
        setDisplayName('');
        setServiceIds([]);
        setNotice({ kind: 'success', text: t.added });
      },
      (failure) => {
        setNameError(failure.error.fields?.displayName);
        setServicesError(failure.error.fields?.serviceIds);
        if (failure.error.fields?.displayName) document.getElementById('new-staff-name')?.focus();
      },
    );
  };

  return (
    <div className={styles.stack} aria-busy={pending}>
      <div>
        <h1 className={styles.title}>{t.title}</h1>
        <p className={styles.meta}>{t.intro}</p>
      </div>

      <NoticeArea notice={notice} />

      <section aria-label={t.title} className={styles.section}>
        {props.staff.length === 0 ? (
          <p className={styles.meta}>{t.empty}</p>
        ) : (
          <ul className={styles.list}>
            {props.staff.map((member) => (
              // Key includes the saved values so local edits reset after a refresh.
              <StaffCard
                key={`${member.id}:${member.displayName}:${member.userId}:${member.serviceIds.join()}`}
                slug={props.slug}
                member={member}
                services={props.services}
                linkableMembers={props.linkableMembers}
                runner={runner}
              />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="add-staff-heading" className={styles.section}>
        <h2 id="add-staff-heading" className={styles.heading}>
          {t.addHeading}
        </h2>
        <p className={styles.meta}>{t.addHelp}</p>
        <form className={styles.form} onSubmit={onAdd} noValidate>
          <label htmlFor="new-staff-name">
            {t.displayName}
            <Input
              id="new-staff-name"
              required
              maxLength={STAFF_NAME_MAX_LENGTH}
              autoComplete="off"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
            {nameError && <span role="alert">{nameError}</span>}
          </label>
          <ServiceChoices
            idPrefix="new-staff-services"
            services={props.services}
            selected={serviceIds}
            onChange={setServiceIds}
            error={servicesError}
          />
          <div>
            <Button type="primary" htmlType="submit" loading={pending}>
              {pending ? t.adding : t.add}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
