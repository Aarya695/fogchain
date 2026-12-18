import { ApiError } from "./client";

export interface ApiFailure {
  title: string;
  message: string;
  code: string;
  status: number;
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function errorMessage(error: unknown): ApiFailure {
  if (isApiError(error)) {
    if (error.status === 401) {
      return {
        title: "Operator authentication required",
        message:
          "This API requires a valid bearer JWT. Add an access token in Connection settings. The token stays in memory and is never saved.",
        code: error.code,
        status: error.status,
      };
    }
    if (error.status === 404) {
      return {
        title: "Session or route not found",
        message:
          "Check the exact session ID returned by the API. FogChain treats unknown and non-owned sessions the same way.",
        code: error.code,
        status: error.status,
      };
    }
    if (error.code === "version_conflict") {
      return {
        title: "The decision state changed",
        message: error.message,
        code: error.code,
        status: error.status,
      };
    }
    return {
      title: error.status
        ? `API request failed · ${error.status}`
        : "Connection problem",
      message: error.message,
      code: error.code,
      status: error.status,
    };
  }
  if (error instanceof Error) {
    return {
      title: "Unexpected application error",
      message: error.message,
      code: "unexpected_error",
      status: 0,
    };
  }
  return {
    title: "Unexpected application error",
    message: "An unrecognized error occurred.",
    code: "unexpected_error",
    status: 0,
  };
}
