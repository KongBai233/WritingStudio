import { ZodError } from "zod";

type Handler<T> = () => Promise<T>;

export async function jsonHandler<T>(handler: Handler<T>, init?: ResponseInit): Promise<Response> {
  try {
    const data = await handler();
    return Response.json({ data }, init);
  } catch (error) {
    return apiError(error);
  }
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ApiError("INVALID_JSON", "Request body must be valid JSON", 400);
  }
}

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
    public details?: unknown,
  ) {
    super(message);
  }
}

function apiError(error: unknown): Response {
  if (error instanceof ApiError) {
    return Response.json(
      { error: { code: error.code, message: error.message, details: error.details } },
      { status: error.status },
    );
  }

  if (error instanceof ZodError) {
    return Response.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request body",
          details: error.flatten(),
        },
      },
      { status: 422 },
    );
  }

  const message = error instanceof Error ? error.message : "Unexpected server error";
  if (isClientRequestError(message)) {
    return Response.json({ error: { code: "REQUEST_ERROR", message } }, { status: 400 });
  }

  return Response.json({ error: { code: "SERVER_ERROR", message } }, { status: 500 });
}

function isClientRequestError(message: string) {
  return [
    "confirmed chapter plan",
    "previous chapter must be accepted",
    "Canon conflict",
    "sensitive local reference file",
    "regular file",
    "too large for V1 import",
    "private or local",
    "http or https",
    "accepted chapter",
    "complete before writing",
  ].some((fragment) => message.includes(fragment));
}
