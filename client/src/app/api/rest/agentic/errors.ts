import { AxiosError, AxiosHeaders } from "axios";

/**
 * `NotFound` where readers take a 404 as not reported; `Unavailable` where it
 * would read as nothing yet, as for logs.
 */
export const notServed = (
  path: string,
  reason: "NotFound" | "Unavailable"
): AxiosError => {
  const message = `${path} is not served by this Hub`;
  return new AxiosError(
    message,
    AxiosError.ERR_BAD_REQUEST,
    undefined,
    undefined,
    reason === "NotFound"
      ? {
          status: 404,
          statusText: "Not Found",
          data: { error: message },
          headers: {},
          config: { headers: new AxiosHeaders() },
        }
      : undefined
  );
};
