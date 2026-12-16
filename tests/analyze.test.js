import test from "node:test";
import assert from "node:assert/strict";
import handler, { MODELS, parseModelResponse } from "../api/analyze.js";

test("starts with OpenRouter's dynamic free router and keeps vision fallbacks", () => {
  assert.equal(MODELS[0], "openrouter/free");
  assert.ok(MODELS.slice(1).every(model => model.endsWith(":free")));
  assert.ok(!MODELS.includes("meta/muse-ember-1.1:free"));
});

test("falls back to a direct vision model when the free router has no endpoint", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENROUTER_API_KEY;
  const attempted = [];
  process.env.OPENROUTER_API_KEY = "test-key";
  globalThis.fetch = async (_url, options) => {
    const { model } = JSON.parse(options.body);
    attempted.push(model);
    if (model === "openrouter/free") {
      return new Response(JSON.stringify({ error: { message: "No endpoints found" } }), { status: 503 });
    }
    return new Response(JSON.stringify({
      model,
      choices: [{ message: { content: '{"items":[{"name":"Café","price":2500}]}' } }],
    }), { status: 200 });
  };

  try {
    const response = {
      statusCode: 0,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
    };
    await handler({ method: "POST", body: { base64: "abc", mimeType: "image/jpeg" } }, response);
    assert.deepEqual(attempted, MODELS.slice(0, 2));
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.model, MODELS[1]);
    assert.equal(JSON.parse(response.body.content[0].text).items[0].name, "Café");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = originalKey;
  }
});

test("accepts text segments from multimodal content and disables extended reasoning", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = "test-key";
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.reasoning.effort, "none");
    assert.equal(body.response_format, undefined);
    return new Response(JSON.stringify({
      model: MODELS[0],
      choices: [{ message: { content: [{ type: "text", text: '{"items":[{"name":"Sopa","price":4900}]}' }] } }],
    }), { status: 200 });
  };

  try {
    const response = {
      statusCode: 0,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
    };
    await handler({ method: "POST", body: { base64: "abc", mimeType: "image/jpeg" } }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(JSON.parse(response.body.content[0].text).items[0].name, "Sopa");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = originalKey;
  }
});

test("parses JSON returned inside a markdown fence and normalizes receipt items", () => {
  const result = parseModelResponse('```json\n{"items":[{"name":"Empanada","qty":2,"price":"5990"}],"propina":10}\n```');
  assert.deepEqual(result, {
    items: [{ name: "Empanada", qty: 2, price: 5990 }],
    propina: 10,
    descuento: 0,
    descMode: "total",
  });
});

test("rejects a successful but non-JSON model response so the API can try the next model", () => {
  assert.throws(() => parseModelResponse("No alcanzo a leer la boleta"), /no contiene JSON/);
});

test("rejects empty or unusable item lists so the API can try the next model", () => {
  assert.throws(() => parseModelResponse('{"items":[],"propina":0}'), /No se reconocieron productos/);
  assert.throws(() => parseModelResponse('{"items":[{"name":"","price":0}]}'), /No se reconocieron productos/);
});

test("extracts JSON when a model adds a short preamble", () => {
  const result = parseModelResponse('Resultado: {"items":[{"name":"Café","price":2500}]}');
  assert.equal(result.items[0].name, "Café");
  assert.equal(result.items[0].price, 2500);
});
