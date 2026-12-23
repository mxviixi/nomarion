import { MAX_OUTPUT, type Usage } from "../../shared/ai/catalog";
import { ApiError, type Env } from "../platform";
export type ProviderResult = {
  id: string;
  status: string;
  usage: Usage;
  output: Array<{
    type: string;
    name?: string;
    call_id?: string;
    arguments?: string;
    content?: Array<{ type: string; text?: string }>;
  }>;
};
export type ProviderInput = {
  model: string;
  instructions: string;
  input: unknown[];
  tools: unknown[];
  text?: unknown;
};
export class OpenAIProvider {
  constructor(
    private env: Env,
    private transport: typeof fetch = (...args) => fetch(...args),
  ) {}
  private async request(path: string, value: unknown, timeout: number) {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json",
    };
    if (this.env.OPENAI_PROJECT_ID)
      headers["OpenAI-Project"] = this.env.OPENAI_PROJECT_ID;
    if (this.env.OPENAI_ORG_ID)
      headers["OpenAI-Organization"] = this.env.OPENAI_ORG_ID;
    const response = await this.transport(
      `https://api.openai.com/v1/responses${path}`,
      {
        method: "POST",
        headers,
        body: JSON.stringify(value),
        signal: AbortSignal.timeout(timeout),
      },
    );
    // Do not expose provider bodies (which can include request content) or retry inference.
    if (!response.ok) {
      // Safe operational metadata only: no provider body, prompt, or credentials.
      console.warn("OpenAI request rejected", {
        operation: path ? "count_tokens" : "respond",
        status: response.status,
      });
      throw new ApiError("PROVIDER_UNAVAILABLE", 503);
    }
    return response.json();
  }
  async count(input: ProviderInput, timeout: number): Promise<number> {
    const result = (await this.request("/input_tokens", input, timeout)) as {
      input_tokens: number;
    };
    if (!Number.isSafeInteger(result.input_tokens) || result.input_tokens < 0)
      throw new ApiError("INVALID_USAGE");
    return result.input_tokens;
  }
  async respond(
    input: ProviderInput,
    timeout: number,
  ): Promise<ProviderResult> {
    return this.request(
      "",
      {
        ...input,
        store: false,
        max_output_tokens: MAX_OUTPUT,
        service_tier: "default",
        parallel_tool_calls: false,
        include: ["reasoning.encrypted_content"],
      },
      timeout,
    ) as Promise<ProviderResult>;
  }
  async classify(input: ProviderInput, timeout: number): Promise<ProviderResult> {
    return this.request(
      "",
      {
        ...input,
        store: false,
        max_output_tokens: 80,
        service_tier: "default",
      },
      timeout,
    ) as Promise<ProviderResult>;
  }
}
