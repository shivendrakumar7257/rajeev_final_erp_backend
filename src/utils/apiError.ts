export interface ValidationErrorDetail {
  field: string;
  message: string;
}

export interface ApiErrorOptions {
  statusCode: number;
  code: string;
  message: string;
  errors?: ValidationErrorDetail[];
  isOperational?: boolean;
  cause?: unknown;
}

export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly errors?: ValidationErrorDetail[];
  public readonly isOperational: boolean;

  constructor(options: ApiErrorOptions) {
    super(options.message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'ApiError';
    this.statusCode = options.statusCode;
    this.code = options.code;
    this.errors = options.errors;
    this.isOperational = options.isOperational ?? true;
    Error.captureStackTrace(this, ApiError);
  }

  static badRequest(message: string, code = 'BAD_REQUEST'): ApiError {
    return new ApiError({ statusCode: 400, code, message });
  }

  static unauthorized(message = 'Authentication required', code = 'UNAUTHORIZED'): ApiError {
    return new ApiError({ statusCode: 401, code, message });
  }

  static forbidden(message = 'Access denied', code = 'FORBIDDEN'): ApiError {
    return new ApiError({ statusCode: 403, code, message });
  }

  static notFound(message = 'Resource not found', code = 'NOT_FOUND'): ApiError {
    return new ApiError({ statusCode: 404, code, message });
  }

  static conflict(message: string, code = 'CONFLICT'): ApiError {
    return new ApiError({ statusCode: 409, code, message });
  }

  static validation(
    errors: ValidationErrorDetail[],
    message = 'Validation failed',
    code = 'VALIDATION_ERROR',
  ): ApiError {
    return new ApiError({ statusCode: 422, code, message, errors });
  }

  static tooManyRequests(message = 'Too many requests', code = 'RATE_LIMIT_EXCEEDED'): ApiError {
    return new ApiError({ statusCode: 429, code, message });
  }

  static internal(message = 'Internal server error', code = 'INTERNAL_SERVER_ERROR'): ApiError {
    return new ApiError({ statusCode: 500, code, message, isOperational: false });
  }

  static serviceUnavailable(
    message = 'Service temporarily unavailable',
    code = 'SERVICE_UNAVAILABLE',
  ): ApiError {
    return new ApiError({ statusCode: 503, code, message });
  }
}
