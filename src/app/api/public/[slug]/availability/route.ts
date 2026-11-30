import { NextResponse } from 'next/server';
import { AppError, fromZodError, httpStatusOf, toErrorBody } from '@/lib/errors';
import { clientIp } from '@/server/auth/client-ip';
import {
  consumeAvailabilityRateLimit,
  getAvailability,
} from '@/server/modules/availability/service';
import { availabilityQuerySchema } from '@/server/modules/availability/schema';

const headers = { 'Cache-Control': 'no-store' };

export async function GET(
  request: Request,
  context: RouteContext<'/api/public/[slug]/availability'>,
) {
  try {
    const { slug } = await context.params;
    const parsed = availabilityQuerySchema.safeParse(
      Object.fromEntries(new URL(request.url).searchParams),
    );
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
    return NextResponse.json(toErrorBody(error), {
      status: httpStatusOf(toErrorBody(error).code),
      headers,
    });
  }
}
