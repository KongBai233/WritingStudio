// Chat Completions SSE transport. Only completed text leaves this module.
const MAX_STREAM_BYTES = 16 * 1024 * 1024;
const MAX_EVENT_CHARACTERS = 1024 * 1024;

export async function readOpenAICompletionStream(response, signal, onProgress = null) {
  if (!response.body?.getReader) throw new Error('LLM API 流式响应缺少可读取的正文');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let buffer = '';
  let data = [];
  let eventType = '';
  let eventCharacters = 0;
  let bytes = 0;
  let output = '';
  let hasReasoning = false;
  let finishReason = null;
  let completed = false;
  const cancel = () => { reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', cancel, { once: true });

  function dispatch() {
    if (eventType === 'error') throw new Error('LLM API 流式响应报告错误，请检查模型或 API 服务状态');
    if (!data.length) return;
    const payload = data.join('\n');
    if (payload.trim() === '[DONE]') {
      if (!finishReason) throw new Error('LLM API 流式响应未完整结束：缺少生成完成标记');
      completed = true;
      return;
    }
    let chunk;
    try { chunk = JSON.parse(payload); }
    catch { throw new Error('LLM API 流式响应格式无效'); }
    if (!chunk || typeof chunk !== 'object' || Array.isArray(chunk)) throw new Error('LLM API 流式响应格式无效');
    if (chunk.error || chunk.type === 'error') throw new Error('LLM API 流式响应报告错误，请检查模型或 API 服务状态');
    const choice = Array.isArray(chunk.choices)
      ? chunk.choices.find(item => item?.index === 0 || item?.index === undefined)
      : null;
    if (!choice) return; // Usage and heartbeat events carry no final text.
    const content = choice.delta?.content;
    if (content != null && typeof content !== 'string') throw new Error('LLM API 流式正文格式无效');
    if (content) {
      if (finishReason) throw new Error('LLM API 流式响应在完成标记后仍返回正文');
      output += content;
      onProgress?.({ textCharacters: [...output].length });
    }
    hasReasoning ||= Boolean(choice.delta?.reasoning_content);
    if (choice.finish_reason) {
      if (choice.finish_reason === 'length') throw new Error('LLM API 输出因 token 上限截断，请减少单次生成内容或调整输出上限');
      if (choice.finish_reason !== 'stop') throw new Error('LLM API 流式响应未正常完成，请检查模型或 API 服务状态');
      finishReason = choice.finish_reason;
    }
  }

  function consumeLine(line) {
    if (!line) {
      dispatch();
      data = [];
      eventType = '';
      eventCharacters = 0;
      return;
    }
    eventCharacters += line.length;
    if (eventCharacters > MAX_EVENT_CHARACTERS) throw new Error('LLM API 流式事件超过大小上限');
    if (line.startsWith(':')) return;
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
    if (field === 'data') data.push(value);
    else if (field === 'event') eventType = value;
  }

  function consumeText(text, eof = false) {
    buffer += text;
    while (!completed) {
      const newline = buffer.search(/[\r\n]/);
      if (newline < 0) break;
      // Preserve a CR at the chunk boundary until its possible LF arrives.
      if (!eof && buffer[newline] === '\r' && newline === buffer.length - 1) break;
      const width = buffer[newline] === '\r' && buffer[newline + 1] === '\n' ? 2 : 1;
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + width);
      consumeLine(line);
    }
    if (buffer.length > MAX_EVENT_CHARACTERS) throw new Error('LLM API 流式事件超过大小上限');
  }

  try {
    if (signal?.aborted) cancel();
    while (!completed) {
      const { value, done } = await reader.read();
      let text;
      if (!done) {
        bytes += value.byteLength;
        onProgress?.({ receivedBytes: bytes });
        if (bytes > MAX_STREAM_BYTES) throw new Error('LLM API 流式响应超过大小上限');
      }
      try { text = done ? decoder.decode() : decoder.decode(value, { stream: true }); }
      catch { throw new Error('LLM API 流式响应字符编码格式无效'); }
      consumeText(text, done);
      if (done) break;
    }
    if (!completed) throw new Error('LLM API 流式响应未完整结束，请稍后重试');
    return { message: { content: output, reasoning_content: hasReasoning ? 'present' : '' }, finish_reason: finishReason };
  } finally {
    signal?.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}
