'use client';

import { App, Button, Checkbox, Form, Input, Space } from 'antd';
import { useState } from 'react';
import { useActionRunner } from '@/components/admin/action-runner';
import { ActionNoticeArea, requiredMark } from '@/components/admin/form-kit';
import { toFormFailure } from '@/components/admin/action-errors';
import { th } from '@/i18n/th';
import { formatMoney, minorToInput } from '@/lib/money';
import { SERVICE_NAME_MAX_LENGTH } from '@/server/modules/catalog/schema';
import type { ServiceRow } from '@/server/modules/catalog/service';
import styles from '@/app/app/manage.module.css';
import { createServiceAction, setServiceActiveAction, updateServiceAction } from './actions';

const t = th.services;
type Values = {
  name: string;
  durationMinutes: number;
  price: string;
  deposit: string;
  active: boolean;
};

export function ServicesPanel(props: { slug: string; currency: string; services: ServiceRow[] }) {
  const { modal } = App.useApp();
  const [form] = Form.useForm<Values>();
  const { pending, notice, setNotice, run } = useActionRunner();
  const [editing, setEditing] = useState<ServiceRow | null>(null);
  const submit = (values: Values) => {
    if (pending) return;
    const save = () =>
      run(
        () =>
          editing
            ? updateServiceAction(props.slug, { ...values, serviceId: editing.id })
            : createServiceAction(props.slug, values),
        () => {
          setEditing(null);
          form.resetFields();
          setNotice({ kind: 'success', text: t.saved });
        },
        (failure) => {
          const mapped = toFormFailure(
            failure.error,
            ['name', 'durationMinutes', 'price', 'deposit', 'active'] as const,
            t.errorSummary,
          );
          form.setFields(mapped.fields);
          setNotice(mapped.notice);
          if (mapped.firstField) form.focusField(mapped.firstField);
        },
      );
    if (editing?.active && !values.active)
      modal.confirm({
        title: t.closeConfirm,
        okText: th.common.confirm,
        cancelText: th.common.cancel,
        onOk: save,
      });
    else save();
  };
  const toggle = (service: ServiceRow) => {
    const active = !service.active;
    const save = () =>
      run(
        () => setServiceActiveAction(props.slug, { serviceId: service.id, active }),
        () => setNotice({ kind: 'success', text: active ? t.opened : t.closed }),
      );
    if (!active)
      modal.confirm({
        title: t.closeConfirm,
        okText: th.common.confirm,
        cancelText: th.common.cancel,
        onOk: save,
      });
    else save();
  };
  return (
    <div className={styles.stack} aria-busy={pending}>
      <h1 className={styles.title}>{t.title}</h1>
      <ActionNoticeArea notice={notice} />
      <section aria-label={t.title} className={styles.section}>
        {props.services.length === 0 ? (
          <p className={styles.meta}>{t.empty}</p>
        ) : (
          <ul className={styles.list}>
            {props.services.map((s) => (
              <li key={s.id} className={`${styles.row} ${s.active ? '' : styles.inactive}`}>
                <div className={styles.who}>
                  <span className={styles.name}>
                    {s.name}{' '}
                    <span className={s.active ? styles.badge : styles.badgeMuted}>
                      {s.active ? t.active : t.inactive}
                    </span>
                  </span>
                  <span className={styles.meta}>
                    {t.durationValue(s.durationMinutes)} ·{' '}
                    {formatMoney(s.priceMinor, props.currency)}
                    {s.depositMinor > 0 &&
                      ` · ${t.depositValue(formatMoney(s.depositMinor, props.currency))}`}
                  </span>
                </div>
                <Space wrap>
                  <Button
                    disabled={pending}
                    onClick={() => {
                      setEditing(s);
                      form.setFieldsValue({
                        name: s.name,
                        durationMinutes: s.durationMinutes,
                        price: minorToInput(s.priceMinor),
                        deposit: s.depositMinor ? minorToInput(s.depositMinor) : '',
                        active: s.active,
                      });
                      setNotice(null);
                    }}
                  >
                    {t.edit}
                    <span className={styles.srOnly}> {s.name}</span>
                  </Button>
                  <Button disabled={pending} onClick={() => toggle(s)}>
                    {s.active ? t.closeService : t.openService}
                    <span className={styles.srOnly}> {s.name}</span>
                  </Button>
                </Space>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="service-form-heading" className={styles.section}>
        <h2 id="service-form-heading" className={styles.heading}>
          {editing ? t.editHeading(editing.name) : t.addHeading}
        </h2>
        <Form
          form={form}
          className={styles.form}
          layout="vertical"
          requiredMark={requiredMark}
          initialValues={{ active: true }}
          onFinish={submit}
        >
          <Form.Item name="name" label={t.name} required rules={[{ required: true }]}>
            <Input maxLength={SERVICE_NAME_MAX_LENGTH} autoComplete="off" />
          </Form.Item>
          <Form.Item
            name="durationMinutes"
            label={t.duration}
            required
            rules={[{ required: true }]}
          >
            <Input inputMode="numeric" autoComplete="off" />
          </Form.Item>
          <Form.Item
            name="price"
            label={t.price(props.currency)}
            required
            rules={[{ required: true }]}
          >
            <Input inputMode="decimal" autoComplete="off" />
          </Form.Item>
          <Form.Item name="deposit" label={t.deposit(props.currency)} extra={t.depositHelp}>
            <Input inputMode="decimal" autoComplete="off" />
          </Form.Item>
          <Form.Item name="active" valuePropName="checked">
            <Checkbox>{t.activeLabel}</Checkbox>
          </Form.Item>
          <Space wrap>
            <Button type="primary" htmlType="submit" loading={pending}>
              {pending ? t.submitting : t.submit}
            </Button>
            {editing && (
              <Button
                disabled={pending}
                onClick={() => {
                  setEditing(null);
                  form.resetFields();
                }}
              >
                {t.cancel}
              </Button>
            )}
          </Space>
        </Form>
      </section>
    </div>
  );
}
