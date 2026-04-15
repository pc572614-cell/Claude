import axios, { type AxiosError } from "axios";
import type { ToolDefinition, HttpRequestInput } from "../types.js";

const MAX_RESPONSE_CHARS = 20_000;

export const httpRequestTool: ToolDefinition = {
  spec: {
    name: "http_request",
    description:
      "Make an HTTP request to an external URL or API. Supports GET, POST, PUT, PATCH, and DELETE. Returns the response body.",
    input_schema: {
      type: "object" as const,
      properties: {
        method: {
          type: "string",
          enum: ["GET", "POST", "PUT", "PATCH", "DELETE"],
          description: "HTTP method",
        },
        url: {
          type: "string",
          description: "The full URL to request",
        },
        headers: {
          type: "object",
          description: "Optional request headers as key-value pairs",
          additionalProperties: { type: "string" },
        },
        body: {
          description: "Optional request body (for POST/PUT/PATCH). Will be JSON-serialized if an object.",
        },
      },
      required: ["method", "url"],
    },
  },
  async execute(input) {
    const { method, url, headers, body } = input as unknown as HttpRequestInput;
    try {
      const response = await axios.request({
        method,
        url,
        headers,
        data: body,
        timeout: 30_000,
        validateStatus: () => true, // never throw on HTTP error codes
      });
      let responseBody: string;
      if (typeof response.data === "string") {
        responseBody = response.data;
      } else {
        responseBody = JSON.stringify(response.data, null, 2);
      }
      if (responseBody.length > MAX_RESPONSE_CHARS) {
        responseBody =
          responseBody.slice(0, MAX_RESPONSE_CHARS) +
          `\n... (truncated, ${responseBody.length} total chars)`;
      }
      const statusLine = `HTTP ${response.status} ${response.statusText}`;
      if (response.status >= 400) {
        return `ERROR: ${statusLine}\n${responseBody}`;
      }
      return `${statusLine}\n${responseBody}`;
    } catch (err: unknown) {
      const axiosErr = err as AxiosError;
      return `ERROR: Request failed: ${axiosErr.message}`;
    }
  },
};
