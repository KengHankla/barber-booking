import { NextResponse } from 'next/server';
import { AppError, fromZodError, httpStatusOf, toErrorBody } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { clientIp } from '@/server/auth/client-ip';
import { bookAppointmentSchema } from '@/server/modules/appointments/schema';
import {
  bookPublicAppointment,
  consumeAppointmentRateLimit,
} from '@/server/modules/appointments/service';

const route = '/api/public/[slug]/appointments';
const headers = { 'Cache-Control': 'no-store' };
const MAX_BODY_BYTES = 16 * 1024;

async function readJson(request: Request): Promise<unknown> {
  if (!request.body) throw new AppError('VALIDATION');

  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) {
        // Cancellation can reach the transport. The HTTP error can be returned independently.
        void reader.cancel().catch(() => {});
        throw new AppError('VALIDATION');
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch {
    throw new AppError('VALIDATION');
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: Request, context: RouteContext<typeof route>) {
  const { slug } = await context.params;
  try {
    const limit = await consumeAppointmentRateLimit(clientIp(request.headers), slug);
    if (!limit.allowed) {
      return NextResponse.json(toErrorBody(new AppError('RATE_LIMITED')), {
        status: 429,
        headers: { ...headers, 'Retry-After': String(limit.retryAfterSeconds) },
      });
    }

    const parsed = bookAppointmentSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      return NextResponse.json(toErrorBody(fromZodError(parsed.error)), { status: 400, headers });
    }
    const result = await bookPublicAppointment(slug, parsed.data);
    return NextResponse.json(
      {
        referenceCode: result.referenceCode,
        startsAt: result.startsAt.toISOString(),
        endsAt: result.endsAt.toISOString(),
        tenantTimezone: result.tenantTimezone,
        serviceName: result.serviceName,
        staffName: result.staffName,
        manageLink: result.manageLink,
      },
      { status: 201, headers },
    );
  } catch (error) {
    const body = toErrorBody(error);
    if (body.code === 'INTERNAL') {
      logger.error({ slug, route, code: body.code }, 'Appointment request failed');
    }
    const status =
      body.code === 'VALIDATION' && !body.fields?.startsAt ? 400 : httpStatusOf(body.code);
    return NextResponse.json(body, { status, headers });
  }
}
