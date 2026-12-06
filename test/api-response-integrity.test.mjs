import test from 'node:test';
import assert from 'node:assert/strict';
import { callOpenAICompatible, testOpenAICompatibleConnection, formatLLMApiError } from '../lib.mjs';

const config = { baseUrl: 'https://api.example.test/v1', apiKey: 'test-key', model: 'test-model' };

test('connection tests reject empty final text even when HTTP succeeds', async () => {
  const responses = [
    {},
    { choices: [] },
    { choices: [{ message: { content: ' \n\t' } }] },
    { choices: [{ message: { content: [{ type: 'image', image_url: 'ignored' }] } }] },
    { choices: [{ finish_reason: 'length', message: { content: '', reasoning_content: 'private reasoning text' } }] }
  ];
  for (const response of responses) {
    let calls = 0;
    await assert.rejects(testOpenAICompatibleConnection(config, async () => {
      calls++;
      return { ok: true, status: 200, json: async () => response };
    }), error => /未返回可用的最终文本/.test(error.message) && !error.message.includes('private reasoning text'));
    assert.equal(calls, 1);
  }
});

test('connection tests retain structured final text support', async () => {
  const result = await testOpenAICompatibleConnection(config, async () => ({
    ok: true, status: 200,
    json: async () => ({ choices: [{ message: { content: [{ type: 'text', text: '连接正常' }] } }] })
  }));
  assert.equal(result.ok, true);
  assert.equal(result.output, '连接正常');
});

test('524 diagnostics identify upstream timeouts without echoing private HTML', () => {
  const html = '<html><title>private-provider / private-request</title><p>secret-body</p></html>';
  for (const body of [html, '']) {
    const error = formatLLMApiError(524, body, config.baseUrl);
    assert.match(error, /LLM API 524/);
    assert.match(error, /上游.*超时|超时.*上游/);
    assert.match(error, /稍后重试|换.*模型/);
    assert.doesNotMatch(error, /private-provider|private-request|secret-body|<html>/);
  }
});

const chunk = (content, finishReason = null, index = 0) => ({ choices: [{ index, delta: { content }, finish_reason: finishReason }] });
const event = payload => `data: ${JSON.stringify(payload)}\n\n`;
const completeStream = text => event(chunk(text)) + event(chunk('', 'stop')) + 'data: [DONE]\n\n';
const streamResponse = text => new Response(text, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });

test('transport telemetry records safe completed stream timings and ignores observer exceptions', async () => {
  let telemetry;
  const output = await callOpenAICompatible({ ...config, prompt: 'private-prompt' }, {
    stream: true, requester: async () => streamResponse(completeStream('private-text🙂')),
    onTelemetry: value => { telemetry = value; throw new Error('observer failure'); }
  });
  assert.equal(output, 'private-text🙂');
  assert.equal(telemetry.transport, 'sse');
  assert.equal(telemetry.completed, true);
  assert.ok(telemetry.headersMs >= 0 && telemetry.firstByteMs >= telemetry.headersMs);
  assert.ok(telemetry.firstTextMs >= telemetry.firstByteMs && telemetry.totalMs >= telemetry.firstTextMs);
  assert.equal(telemetry.textCharacters, [...output].length);
  assert.ok(telemetry.receivedBytes > 0);
  assert.doesNotMatch(JSON.stringify(telemetry), /private|example|test-key|https/);
});

test('timeout telemetry distinguishes no headers from a stalled stream without accepting partial text', async () => {
  for (const responseReceived of [false, true]) {
    let telemetry;
    await assert.rejects(callOpenAICompatible({ ...config, prompt: 'private-prompt' }, {
      stream: true, timeoutMs: 20,
      requester: async () => responseReceived ? new Response(new ReadableStream({ start(controller) {
        controller.enqueue(new TextEncoder().encode(event(chunk('partial-secret'))));
      } }), { headers: { 'Content-Type': 'text/event-stream' } }) : new Promise(() => {}),
      onTelemetry: value => { telemetry = value; }
    }), /超时/);
    assert.equal(telemetry.completed, false);
    assert.equal(telemetry.headersMs === null, !responseReceived);
    assert.equal(telemetry.firstTextMs === null, !responseReceived);
    assert.doesNotMatch(JSON.stringify(telemetry), /private|secret|test-key|https/);
  }
});

test('JSON fallback telemetry leaves unmeasured stream timings null and reports only completed final text', async () => {
  let telemetry;
  const output = await callOpenAICompatible({ ...config, prompt: 'private-prompt' }, {
    stream: true, requester: async () => Response.json({ choices: [{ message: { content: '完整正文' }, finish_reason: 'stop' }] }),
    onTelemetry: value => { telemetry = value; }
  });
  assert.equal(output, '完整正文');
  assert.equal(telemetry.transport, 'json');
  assert.equal(telemetry.completed, true);
  assert.equal(telemetry.firstByteMs, null);
  assert.equal(telemetry.firstTextMs, null);
});

test('stream generation preserves UTF-8 across fragmented SSE lines and ignores reasoning and other choices', async () => {
  const text = ': heartbeat\r\n\r\n'
    + 'data: {"choices":\r\ndata: [{"index":0,"delta":{"reasoning_content":"private reasoning"}}]}\r\n\r\n'
    + event(chunk('旁支', null, 1))
    + event(chunk('正文🙂')) + event(chunk('尾段', 'stop'))
    + event({ choices: [], usage: { total_tokens: 10 } }) + 'data: [DONE]\r\n\r\n';
  const bytes = new TextEncoder().encode(text);
  let position = 0;
  let calls = 0;
  let request;
  const output = await callOpenAICompatible({ ...config, prompt: '稳定提示词', temperature: 0.5 }, {
    stream: true, maxTokens: 4096,
    requester: async (_url, options) => {
      calls++;
      request = JSON.parse(options.body);
      return new Response(new ReadableStream({
        pull(controller) {
          if (position === bytes.length) controller.close();
          else controller.enqueue(bytes.slice(position, ++position));
        }
      }), { headers: { 'Content-Type': 'text/event-stream' } });
    }
  });
  assert.equal(output, '正文🙂尾段');
  assert.equal(calls, 1);
  assert.equal(request.stream, true);
  assert.equal(request.max_tokens, 4096);
  assert.equal(request.temperature, 0.5);
  assert.deepEqual(request.messages, [{ role: 'user', content: '稳定提示词' }]);
});

test('stream generation completes at DONE without waiting for the HTTP connection to close', async () => {
  let cancelled = false;
  const response = new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode(completeStream('完整正文'))); },
    cancel() { cancelled = true; }
  }), { headers: { 'Content-Type': 'text/event-stream' } });
  const output = await callOpenAICompatible({ ...config, prompt: '正文' }, {
    stream: true, timeoutMs: 100, requester: async () => response
  });
  assert.equal(output, '完整正文');
  assert.equal(cancelled, true);
});

test('stream generation rejects incomplete, invalid and failed streams without returning partial prose or error details', async () => {
  const cases = [
    [event(chunk('半篇正文')), /流式.*未完整结束/],
    [event(chunk('半篇正文', 'stop')), /流式.*未完整结束/],
    [event(chunk('半篇正文')) + 'data: [DONE]\n\n', /流式.*未完整结束/],
    ['data: broken-json-secret\n\n', /流式.*格式/],
    [event(chunk('半篇正文')) + event({ error: { message: 'private-key provider-error' } }), /流式.*错误/],
    ['event: error\ndata: provider-error private-key\n\n', /流式.*错误/],
    [event({ choices: [{ index: 0, delta: { reasoning_content: 'private-key' }, finish_reason: 'stop' }] }) + 'data: [DONE]\n\n', /未返回可用的最终文本/]
  ];
  for (const [input, pattern] of cases) {
    let calls = 0;
    await assert.rejects(callOpenAICompatible({ ...config, prompt: '正文' }, {
      stream: true, requester: async () => { calls++; return streamResponse(input); }
    }), error => pattern.test(error.message) && !/private-key|provider-error|broken-json-secret/.test(error.message));
    assert.equal(calls, 1);
  }
});

test('stream time limits cancel a stalled response without accepting the received prefix', async () => {
  let aborted = false;
  let cancelled = false;
  await assert.rejects(callOpenAICompatible({ ...config, prompt: '正文' }, {
    stream: true, timeoutMs: 20,
    requester: async (_url, options) => {
      options.signal.addEventListener('abort', () => { aborted = true; });
      return new Response(new ReadableStream({
        start(controller) { controller.enqueue(new TextEncoder().encode(event(chunk('半篇正文')))); },
        cancel() { cancelled = true; }
      }), { headers: { 'Content-Type': 'text/event-stream' } });
    }
  }), /超时/);
  assert.equal(aborted, true);
  assert.equal(cancelled, true);
});

test('a provider may return ordinary JSON to a stream request without another API call', async () => {
  let calls = 0;
  const output = await callOpenAICompatible({ ...config, prompt: '正文' }, {
    stream: true, requester: async () => {
      calls++;
      return Response.json({ choices: [{ message: { content: '完整正文' }, finish_reason: 'stop' }] });
    }
  });
  assert.equal(output, '完整正文');
  assert.equal(calls, 1);
});

test('non-stream callers retain the original request shape and HTTP failures are not parsed as SSE', async () => {
  await callOpenAICompatible({ ...config, prompt: '正文' }, {
    requester: async (_url, options) => {
      assert.equal(Object.hasOwn(JSON.parse(options.body), 'stream'), false);
      return Response.json({ choices: [{ message: { content: '正文' } }] });
    }
  });
  await assert.rejects(callOpenAICompatible({ ...config, prompt: '正文' }, {
    stream: true, requester: async () => new Response('<html>private-body</html>', {
      status: 524, headers: { 'Content-Type': 'text/event-stream' }
    })
  }), /LLM API 524.*上游/);
});

test('stream requests reject token-truncated results even if the provider returns JSON', async () => {
  for (const response of [
    streamResponse(event(chunk('半篇正文', 'length')) + 'data: [DONE]\n\n'),
    Response.json({ choices: [{ message: { content: '半篇正文' }, finish_reason: 'length' }] })
  ]) {
    await assert.rejects(callOpenAICompatible({ ...config, prompt: '正文' }, {
      stream: true, requester: async () => response
    }), /token.*截断/);
  }
});

test('stream parsing supports CR-only lines and rejects oversized events and invalid UTF-8', async () => {
  assert.equal(await callOpenAICompatible({ ...config, prompt: '正文' }, {
    stream: true, requester: async () => streamResponse('\uFEFF' + completeStream('正文').replaceAll('\n', '\r'))
  }), '正文');
  await assert.rejects(callOpenAICompatible({ ...config, prompt: '正文' }, {
    stream: true, requester: async () => streamResponse('data: ' + 'a'.repeat(1024 * 1024 + 1))
  }), /大小上限/);
  await assert.rejects(callOpenAICompatible({ ...config, prompt: '正文' }, {
    stream: true, requester: async () => new Response(Uint8Array.from([0xc3, 0x28]), { headers: { 'Content-Type': 'text/event-stream' } })
  }), /字符编码格式/);
});
