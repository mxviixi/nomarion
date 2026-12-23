// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { SAMPLE_PLAN } from "../../src/lib/finance";
import { boundedLifeContext, patchedPlan, scenarioResults } from "./context";
import { validateAttachment } from "./attachments";
import { OpenAIProvider } from "./provider";
import { billingReady, verifySignature } from "../billing/stripe";
import type { Env } from "../platform";
describe("AI boundaries", () => {
  it("bounds Life targeting context to the exact user and omits sensitive content", () => {
    const base = { household_id: "house-a", owner_id: "user-a" };
    const context = boundedLifeContext("house-a", "user-a", {
      inbox: [
        ...Array.from({ length: 30 }, (_, index) => ({
          ...base,
          id: `i${index}`,
          title: `Item ${index}`,
          details: "private",
          state: "open",
          visibility: "personal",
          version: 1,
        })),
        {
          ...base,
          owner_id: "user-b",
          id: "foreign",
          title: "Foreign",
          state: "open",
          version: 1,
        },
      ],
      routines: [
        {
          ...base,
          id: "r1",
          title: "Morning",
          steps: [{ title: "Sensitive step" }],
          visibility: "personal",
          estimated_minutes: 10,
          recurrence: { kind: "daily" },
          version: 2,
        },
      ],
      reminders: [
        {
          ...base,
          id: "m1",
          source: "inbox",
          source_id: "i1",
          due_at: "2026-10-04T12:00:00Z",
          state: "scheduled",
          version: 3,
        },
      ],
      capacity: { ...base, max_items: 4, max_minutes: 90, version: 4 },
    });
    expect(context.inbox).toHaveLength(25);
    expect(context.inbox.some((item) => item.id === "foreign")).toBe(false);
    expect(context.inbox[0]).not.toHaveProperty("details");
    expect(context.routines[0]).not.toHaveProperty("steps");
    expect(context.capacity).toEqual({
      max_items: 4,
      max_minutes: 90,
      version: 4,
    });
  });
  it("does not bind the runtime fetch function to a provider instance", async () => {
    const provider = new OpenAIProvider({ OPENAI_API_KEY: "fixture" } as Env);
    vi.stubGlobal("fetch", function (this: unknown) {
      expect(this).not.toBe(provider);
      return Promise.resolve(Response.json({ input_tokens: 10 }));
    });
    try {
      expect(
        await provider.count(
          { model: "gpt-5.6-luna", instructions: "", input: [], tools: [] },
          1000,
        ),
      ).toBe(10);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("locks production checkout even when test keys and the billing flag are present", () => {
    const env = {
      BILLING_ENABLED: "true",
      STRIPE_SECRET_KEY: "sk_test_fixture",
      STRIPE_WEBHOOK_SECRET: "fixture",
      APP_ORIGIN: "https://nomarion.com",
    } as Env;
    expect(billingReady(env)).toBe(false);
    expect(billingReady({ ...env, APP_ORIGIN: "http://127.0.0.1:5173" })).toBe(
      true,
    );
    expect(
      billingReady({
        ...env,
        APP_ORIGIN: "http://127.0.0.1:5173",
        STRIPE_SECRET_KEY: "sk_live_fixture",
      }),
    ).toBe(false);
  });
  it("calculates scenarios without modifying saved values and rejects unsafe patches", () => {
    const results = scenarioResults(SAMPLE_PLAN, [
      { name: "Save more", patch: { contribution: 3000 } },
    ]);
    expect(results[0].inputs.contribution).toBe(3000);
    expect(SAMPLE_PLAN.contribution).toBe(2500);
    expect(() => patchedPlan(SAMPLE_PLAN, { user_id: "other" })).toThrow(
      "INVALID_PLAN",
    );
    expect(() => patchedPlan(SAMPLE_PLAN, { income: "9000" })).toThrow(
      "INVALID_PLAN",
    );
    expect(() => patchedPlan(SAMPLE_PLAN, { retirementAge: 20 })).toThrow(
      "INVALID_PLAN",
    );
    expect(() =>
      scenarioResults(SAMPLE_PLAN, Array(6).fill({ name: "x", patch: {} })),
    ).toThrow("INVALID_SCENARIOS");
  });
  it("validates attachment content and rejects unsupported formats and oversized PDFs", async () => {
    expect(
      (
        await validateAttachment(
          "budget.csv",
          "text/csv",
          btoa("income,5000\nspending,2000"),
        )
      ).bytes,
    ).toBeGreaterThan(0);
    await expect(
      validateAttachment("fake.png", "image/png", btoa("not an image")),
    ).rejects.toThrow("INVALID_ATTACHMENT");
    await expect(
      validateAttachment(
        "page.txt",
        "text/plain",
        btoa("<script>alert(1)</script>"),
      ),
    ).rejects.toThrow("INVALID_ATTACHMENT");
    await expect(
      validateAttachment("x.xlsx", "application/vnd.ms-excel", btoa("x")),
    ).rejects.toThrow("UNSUPPORTED_ATTACHMENT");
    const pdf = await PDFDocument.create();
    for (let i = 0; i < 51; i++) pdf.addPage();
    await expect(
      validateAttachment(
        "many.pdf",
        "application/pdf",
        btoa(String.fromCharCode(...(await pdf.save()))),
      ),
    ).rejects.toThrow("INVALID_PDF");
  });
  it("never retries an uncertain provider call and keeps provider errors private", async () => {
    const transport = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "sensitive upstream payload" }), {
        status: 500,
      }),
    );
    const provider = new OpenAIProvider(
      { OPENAI_API_KEY: "test-only" } as Env,
      transport,
    );
    await expect(
      provider.respond(
        { model: "gpt-5.6-luna", instructions: "", input: [], tools: [] },
        1000,
      ),
    ).rejects.toThrow("PROVIDER_UNAVAILABLE");
    expect(transport).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(transport.mock.calls[0][1].body);
    expect(payload.store).toBe(false);
    expect(payload.max_output_tokens).toBe(3000);
  });
  it("requests a bounded strict fixed-category classification", async () => {
    const transport = vi.fn().mockResolvedValue(
      Response.json({
        id: "response",
        status: "completed",
        usage: { input_tokens: 12, output_tokens: 8 },
        output: [
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: '{"category":"home","confidence":0.91}',
              },
            ],
          },
        ],
      }),
    );
    const provider = new OpenAIProvider(
      { OPENAI_API_KEY: "test-only" } as Env,
      transport,
    );
    await provider.classify(
      { model: "gpt-5.6-luna", instructions: "classify", input: [], tools: [] },
      1000,
    );
    const payload = JSON.parse(transport.mock.calls[0][1].body);
    expect(payload.store).toBe(false);
    expect(payload.max_output_tokens).toBe(80);
    expect(payload.tools).toEqual([]);
  });
  it("verifies exact webhook bytes and rejects stale or modified signatures", async () => {
    const secret = "fixture-only";
    const raw = '{"id":"evt_test"}';
    const now = Date.now();
    const t = Math.floor(now / 1000);
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const signature = Array.from(
      new Uint8Array(
        await crypto.subtle.sign(
          "HMAC",
          key,
          new TextEncoder().encode(`${t}.${raw}`),
        ),
      ),
      (n) => n.toString(16).padStart(2, "0"),
    ).join("");
    await expect(
      verifySignature(raw, `t=${t},v1=${signature}`, secret, now),
    ).resolves.toBeUndefined();
    await expect(
      verifySignature(raw + " ", `t=${t},v1=${signature}`, secret, now),
    ).rejects.toThrow("INVALID_SIGNATURE");
    await expect(
      verifySignature(raw, `t=${t},v1=${signature}`, secret, now + 400000),
    ).rejects.toThrow("INVALID_SIGNATURE");
  });
});
