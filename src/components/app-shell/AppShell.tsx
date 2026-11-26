'use client';

import { Button, Drawer, Layout, Menu, type MenuProps } from 'antd';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { LogoutButton } from '@/components/LogoutButton';
import { th } from '@/i18n/th';
import { isActive, type NavItem } from './nav';
import styles from './AppShell.module.css';

const MENU_DRAWER_ID = 'app-menu-drawer';

/**
 * Dashboard shell (screens.md part B), antd reference implementation (ADR-0008):
 * mobile = top bar + menu drawer (+ bottom tab bar for owners), >= 1024px = persistent sider.
 * Which panel shows is decided by CSS media queries, not JS breakpoints, so the server HTML and
 * the first client render match. Menu entries come from `buildNav` (role-aware).
 */
export function AppShell(props: {
  shopName: string;
  roleLabel: string;
  userLabel: string;
  items: NavItem[];
  showTabBar: boolean;
  canSwitchShop: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);

  const selectedKeys = props.items.filter((item) => isActive(item, pathname)).map((i) => i.key);
  // Real links inside the items: antd Menu moves focus to the <a>, so Enter, middle click and
  // "open in new tab" behave like any link; aria-current marks the page for screen readers.
  const menuItems: MenuProps['items'] = props.items.map((item) => ({
    key: item.key,
    label: (
      <Link href={item.href} aria-current={isActive(item, pathname) ? 'page' : undefined}>
        {th.app.nav[item.key]}
      </Link>
    ),
  }));

  const navigation = (onNavigate?: () => void) => (
    <>
      <nav aria-label={th.app.mainNav}>
        <Menu
          mode="inline"
          items={menuItems}
          selectedKeys={selectedKeys}
          onClick={onNavigate}
          className={styles.menu}
        />
      </nav>
      <div className={styles.menuFooter}>
        {props.canSwitchShop && (
          <Link href="/app" className={styles.footerLink} onClick={onNavigate}>
            {th.app.switchShop}
          </Link>
        )}
        <LogoutButton block />
      </div>
    </>
  );

  return (
    <Layout className={props.showTabBar ? `${styles.shell} ${styles.withTabs}` : styles.shell}>
      <a className="skip-link" href="#main">
        {th.common.skipToContent}
      </a>
      <Layout.Header className={styles.topBar}>
        <div className={styles.brand}>
          <span className={styles.shopName}>{props.shopName}</span>
          <span className={styles.userMeta}>
            {props.userLabel} · {props.roleLabel}
          </span>
        </div>
        <Button
          className={styles.menuButton}
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? MENU_DRAWER_ID : undefined}
          onClick={() => setMenuOpen(true)}
        >
          {th.app.menu}
        </Button>
      </Layout.Header>

      <Layout hasSider className={styles.body}>
        <Layout.Sider width={240} theme="light" className={styles.sider}>
          <div className={styles.siderInner}>{navigation()}</div>
        </Layout.Sider>

        <Layout.Content id="main" className={styles.main} tabIndex={-1}>
          {props.children}
        </Layout.Content>
      </Layout>

      <Drawer
        id={MENU_DRAWER_ID}
        title={th.app.menu}
        placement="right"
        size={300}
        open={menuOpen}
        onClose={closeMenu}
        className={styles.drawer}
      >
        {navigation(closeMenu)}
      </Drawer>

      {props.showTabBar && (
        <nav aria-label={th.app.tabNav} className={styles.tabBar}>
          <ul className={styles.tabList}>
            {props.items
              .filter((item) => item.primary)
              .map((item) => (
                <li key={item.key}>
                  <Link
                    href={item.href}
                    aria-current={isActive(item, pathname) ? 'page' : undefined}
                    className={styles.tabLink}
                  >
                    {th.app.nav[item.key]}
                  </Link>
                </li>
              ))}
          </ul>
        </nav>
      )}
    </Layout>
  );
}
