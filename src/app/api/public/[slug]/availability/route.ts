import { NextResponse } from 'next/server';
import { AppError, fromZodError, httpStatusOf, toErrorBody } from '@/lib/errors';
import { clientIp } from '@/server/auth/client-ip';
import {
  consumeAvailabilityRateLimit,
  getAvailability,
} from '@/server/modules/availability/service';
import { availabilityQuerySchema } from '@/server/modules/availability/schema';
import { logger } from '@/lib/logger';
import { th } from '@/i18n/th';

const headers = { 'Cache-Control': 'no-store' };

export async function GET(
  request: Request,
  context: RouteContext<'/api/public/[slug]/availability'>,
) {
  try {
    const { slug } = await context.params;
    const searchParams = new URL(request.url).searchParams;
    const duplicateErrors = Object.fromEntries(
      (['serviceId', 'staffId', 'date'] as const)
        .filter((key) => searchParams.getAll(key).length > 1)
        .map((key) => [
          key,
          key === 'serviceId'
            ? th.availability.errors.serviceIdRequired
            : key === 'staffId'
              ? th.availability.errors.staffIdInvalid
              : th.availability.errors.dateInvalid,
        ]),
    );
    if (Object.keys(duplicateErrors).length > 0) {
      const error = new AppError('VALIDATION', undefined, { fields: duplicateErrors });
      return NextResponse.json(toErrorBody(error), { status: 400, headers });
    }

    const parsed = availabilityQuerySchema.safeParse(Object.fromEntries(searchParams));
    if (!parsed.success) {
      const error = fromZodError(parsed.error);
      return NextResponse.json(toErrorBody(error), { status: 400, headers });
    }

    const ip = clientIp(request.headers);
    const limit = await consumeAvailabilityRateLimit(ip);
    if (!limit.allowed) {
      const error = new AppError('RATE_LIMITED');
      return NextResponse.json(toErrorBody(error), {
        status: 429,
        headers: { ...headers, 'Retry-After': String(limit.retryAfterSeconds) },
      });
    }

    const result = await getAvailability({ slug, ...parsed.data });
    return NextResponse.json(
      {
        ...result,
        slots: result.slots.map((slot) => ({
          startsAt: slot.startsAt.toISOString(),
          endsAt: slot.endsAt.toISOString(),
          ...('staffId' in slot && slot.staffId ? { staffId: slot.staffId } : {}),
        })),
      },
      { headers },
    );
  } catch (error) {
    const body = toErrorBody(error);
    if (!(error instanceof AppError)) {
      logger.error(
        { err: error, slug: (await context.params).slug, route: '/api/public/[slug]/availability' },
        'Availability request failed',
      );
    }
    return NextResponse.json(body, {
      status: httpStatusOf(body.code),
      headers,
    });
  }
}
