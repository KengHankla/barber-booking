'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, type ReactNode } from 'react';
import { LogoutButton } from '@/components/LogoutButton';
import { th } from '@/i18n/th';
import { isActive, type NavItem } from './nav';
import styles from './AppShell.module.css';

/**
 * Dashboard shell (screens.md part B): mobile = top bar + menu (+ bottom tab for owners),
 * >= 1024px = persistent sidebar. Menu entries come from `buildNav` (role-aware).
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
  const menuRef = useRef<HTMLDetailsElement>(null);

  // Close the mobile menu after navigating.
  useEffect(() => {
    if (menuRef.current) menuRef.current.open = false;
  }, [pathname]);

  const links = (variant: 'side' | 'tab') =>
    props.items
      .filter((item) => variant === 'side' || item.primary)
      .map((item) => {
        const active = isActive(item, pathname);
        return (
          <li key={item.key}>
            <Link
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={variant === 'side' ? styles.sideLink : styles.tabLink}
            >
              {th.app.nav[item.key]}
            </Link>
          </li>
        );
      });

  return (
    <div className={props.showTabBar ? `${styles.shell} ${styles.withTabs}` : styles.shell}>
      <a className="skip-link" href="#main">
        {th.common.skipToContent}
      </a>
      <header className={styles.topBar}>
        <div className={styles.brand}>
          <span className={styles.shopName}>{props.shopName}</span>
          <span className={styles.userMeta}>
            {props.userLabel} · {props.roleLabel}
          </span>
        </div>
        <details ref={menuRef} className={styles.menu}>
          <summary className={styles.menuButton}>{th.app.menu}</summary>
          <div className={styles.menuPanel}>
            <nav aria-label={th.app.mainNav}>
              <ul className={styles.sideList}>{links('side')}</ul>
            </nav>
            <div className={styles.menuFooter}>
              {props.canSwitchShop && <Link href="/app">{th.app.switchShop}</Link>}
              <LogoutButton />
            </div>
          </div>
        </details>
      </header>

      <aside className={styles.sidebar}>
        <nav aria-label={th.app.mainNav}>
          <ul className={styles.sideList}>{links('side')}</ul>
        </nav>
        <div className={styles.menuFooter}>
          {props.canSwitchShop && <Link href="/app">{th.app.switchShop}</Link>}
          <LogoutButton />
        </div>
      </aside>

      <main id="main" className={styles.main} tabIndex={-1}>
        {props.children}
      </main>

      {props.showTabBar && (
        <nav aria-label={th.app.tabNav} className={styles.tabBar}>
          <ul className={styles.tabList}>{links('tab')}</ul>
        </nav>
      )}
    </div>
  );
}
