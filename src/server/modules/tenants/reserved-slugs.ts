/**
 * Slugs a shop may not take (architecture.md section 4): top-level routes of this app, framework
 * paths and words that could impersonate the platform. Single constant; extend with a test.
 * Words shorter than 3 characters can never pass the slug regex but are listed for clarity.
 */
export const RESERVED_SLUGS: readonly string[] = [
  // routes of this app
  'app',
  'api',
  'b',
  'login',
  'logout',
  'signup',
  'register',
  'invite',
  'auth',
  // framework / infrastructure
  '_next',
  'static',
  'assets',
  'public',
  'health',
  'healthz',
  'status',
  'robots',
  'sitemap',
  'favicon',
  'manifest',
  // platform words
  'www',
  'admin',
  'administrator',
  'root',
  'system',
  'dashboard',
  'settings',
  'account',
  'billing',
  'support',
  'help',
  'about',
  'terms',
  'privacy',
  'pricing',
  'blog',
  'docs',
  'mail',
  'email',
  'cron',
  'webhooks',
  'null',
  'undefined',
];

const reserved = new Set(RESERVED_SLUGS);

export function isReservedSlug(slug: string): boolean {
  return reserved.has(slug.toLowerCase());
}
