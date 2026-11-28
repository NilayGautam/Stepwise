/** Errors that map to HTTP responses with a safe, user-facing message. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what = "That item") =>
  new AppError(404, "not_found", `${what} was not found.`);
export const badRequest = (message: string, code = "bad_request") =>
  new AppError(400, code, message);
export const conflict = (message: string, code = "conflict") => new AppError(409, code, message);
export const forbidden = (message: string, code = "forbidden") => new AppError(403, code, message);
