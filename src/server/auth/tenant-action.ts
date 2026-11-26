import type { z } from 'zod';
import {
  AppError,
  fromZodError,
  isAppError,
  toActionFailure,
  type ActionResult,
} from '@/lib/errors';
import { logger } from '@/lib/logger';
import { can, type Action } from './policy';
import { getSessionUserId } from './session';
import { resolveTenantContext, type ResolvedTenantContext } from './tenant-context';

/**
 * `tenantAction({ name, permission, input }, handler)`: the only way to write a dashboard Server
 * Action (architecture.md section 6). Per call: (1) session -> 401, (2) slug -> tenant +
 * membership from DB -> 404, (3) `can(ctx, permission)` -> 403, (4) Zod input -> 422, then the
 * handler. Row-level checks (own appointments) stay in the service, which receives `ctx`.
 *
 * Every action is recorded in a registry so the endpoint matrix test (T1.12) can call each one
 * as anonymous / other tenant / insufficient role.
 */

export interface TenantActionConfig<S extends z.ZodType> {
  /** Unique, e.g. `members.invite`. */
  name: string;
  permission: Action;
  input: S;
  /** Takes an appointment id: matrix adds "staff opens another staff's appointment -> 404". */
  appointmentScoped?: boolean;
  /** Returns appointments: matrix checks staff A never sees staff B's or unlinked providers'. */
  appointmentListScoped?: boolean;
  /** Takes a staffId in input: matrix adds "staff passes another staffId -> 403, no row". */
  staffScopedInput?: boolean;
}

/** Called as `action(tenantSlug, input)`. */
export type TenantActionFn<R> = (tenantSlug: string, input: unknown) => Promise<ActionResult<R>>;

export interface RegisteredAction {
  name: string;
  permission: Action;
  appointmentScoped: boolean;
  appointmentListScoped: boolean;
  staffScopedInput: boolean;
  invoke: TenantActionFn<unknown>;
}

export class ActionRegistry {
  private readonly entries = new Map<string, RegisteredAction>();

  register(entry: RegisteredAction): void {
    // Dev hot reload re-evaluates action modules; elsewhere a duplicate name is a bug.
    if (this.entries.has(entry.name) && process.env.NODE_ENV !== 'development') {
      throw new Error(`tenantAction "${entry.name}" is already registered`);
    }
    this.entries.set(entry.name, entry);
  }

  get(name: string): RegisteredAction | undefined {
    return this.entries.get(name);
  }

  list(): RegisteredAction[] {
    return [...this.entries.values()];
  }
}

export interface TenantActionDeps {
  getUserId: () => Promise<string | null>;
  resolveContext: (userId: string, slug: string) => Promise<ResolvedTenantContext | null>;
  registry: ActionRegistry;
}

export function createTenantActionFactory(deps: TenantActionDeps) {
  return function tenantAction<S extends z.ZodType, R>(
    config: TenantActionConfig<S>,
    handler: (ctx: ResolvedTenantContext, input: z.output<S>) => Promise<R>,
  ): TenantActionFn<R> {
    const invoke: TenantActionFn<R> = async (tenantSlug, rawInput) => {
      try {
        const userId = await deps.getUserId();
        if (!userId) throw new AppError('UNAUTHORIZED');
        const ctx = await deps.resolveContext(userId, tenantSlug);
        if (!ctx) throw new AppError('NOT_FOUND');
        if (!can(ctx, config.permission)) throw new AppError('FORBIDDEN');
        const parsed = config.input.safeParse(rawInput);
        if (!parsed.success) throw fromZodError(parsed.error);
        return { ok: true, data: await handler(ctx, parsed.data) };
      } catch (error) {
        if (!isAppError(error)) {
          logger.error({ err: error, action: config.name }, 'tenant action failed');
        }
        return toActionFailure(error);
      }
    };

    deps.registry.register({
      name: config.name,
      permission: config.permission,
      appointmentScoped: config.appointmentScoped ?? false,
      appointmentListScoped: config.appointmentListScoped ?? false,
      staffScopedInput: config.staffScopedInput ?? false,
      invoke: invoke as TenantActionFn<unknown>,
    });
    return invoke;
  };
}

/** Registry of all dashboard actions in this process (read by the matrix test). */
export const actionRegistry = new ActionRegistry();

export const tenantAction = createTenantActionFactory({
  getUserId: getSessionUserId,
  resolveContext: resolveTenantContext,
  registry: actionRegistry,
});
