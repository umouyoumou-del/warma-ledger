window.WARMA_LLM = (function () {
  let seq = 1;
  const pendingHttp = new Map();
  const pendingStreams = new Map();

  window.__onNativeHttpResult = function (reqId, status, body, err) {
    const item = pendingHttp.get(reqId);
    if (!item) return;
    pendingHttp.delete(reqId);
    if (err && !status) {
      item.reject(new Error(err));
    } else {
      item.resolve({ status, body: body || '', error: err || '' });
    }
  };

  window.__onNativeStreamLine = function (reqId, line) {
    const st = pendingStreams.get(reqId);
    if (!st) return;
    st.handleLine(line);
  };

  window.__onNativeStreamDone = function (reqId, status, err) {
    const st = pendingStreams.get(reqId);
    if (!st) return;
    pendingStreams.delete(reqId);
    const ms = Date.now() - (st.t0 || Date.now());
    if (status >= 200 && status < 400 && !st.aborted) {
      diag('info', `SSE stream ok (${status}, ${ms}ms) ${st.safeUrl || ''}`);
      st.resolve({ content: st.content, reasoning: st.reasoning });
    } else if (st.aborted) {
      diag('warn', `SSE stream aborted (${ms}ms) ${st.safeUrl || ''}`);
      st.resolve({ content: st.content, reasoning: st.reasoning, aborted: true });
    } else {
      diag('error', `SSE stream error (${status}, ${ms}ms) ${st.safeUrl || ''}: ${err || ''}`);
      st.reject(new Error(err || ('HTTP ' + status)));
    }
  };

  function hasNativeBridge() {
    return typeof window.AndroidBridge !== 'undefined' && !!window.AndroidBridge.isNativeAndroid;
  }

  function safeHost(urlStr) {
    try {
      const u = new URL(urlStr);
      return u.protocol + '//' + u.host + u.pathname;
    } catch (_) {
      return String(urlStr || '').split('?')[0].slice(0, 80);
    }
  }

  function diag(level, msg) {
    if (typeof window.__warmaDiagLog === 'function') {
      try { window.__warmaDiagLog(level, 'llm', msg); } catch (_) {}
    }
  }

  function resolveEndpoints(rawBaseUrl) {
    let u = (rawBaseUrl || '').trim().replace(/\/+$/, '');
    if (!u) throw new Error('请先在「设置 → AI 服务配置」中填写服务地址 (Base URL)');
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;

    if (/\/chat\/completions$/i.test(u)) {
      return {
        chatUrl: u,
        modelsUrl: u.replace(/\/chat\/completions$/i, '/models')
      };
    }
    if (/\/(v\d+|v1beta\/openai|compatible-mode\/v1|api\/paas\/v4)$/i.test(u)) {
      return {
        chatUrl: u + '/chat/completions',
        modelsUrl: u + '/models'
      };
    }
    return {
      chatUrl: u + '/v1/chat/completions',
      modelsUrl: u + '/v1/models'
    };
  }

  function buildHeaders(apiKey, extraHeadersStr) {
    const headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    };
    const k = (apiKey || '').trim();
    if (k) {
      headers['Authorization'] = /^Bearer\s+/i.test(k) ? k : ('Bearer ' + k);
    }
    if (extraHeadersStr && extraHeadersStr.trim()) {
      try {
        const parsed = JSON.parse(extraHeadersStr);
        if (parsed && typeof parsed === 'object') {
          Object.keys(parsed).forEach(key => {
            headers[key] = String(parsed[key]);
          });
        }
      } catch (_) {}
    }
    return headers;
  }

  async function httpRequest(method, url, headers, bodyObj, timeoutMs) {
    const bodyStr = bodyObj ? JSON.stringify(bodyObj) : '';
    const t0 = Date.now();
    const target = safeHost(url);
    if (hasNativeBridge()) {
      const reqId = 'req_' + Date.now() + '_' + (seq++);
      return new Promise((resolve, reject) => {
        pendingHttp.set(reqId, {
          resolve: (out) => {
            const ms = Date.now() - t0;
            diag(out.status >= 400 ? 'error' : 'info', `${method} ${target} -> HTTP ${out.status} (${ms}ms)`);
            resolve(out);
          },
          reject: (err) => {
            const ms = Date.now() - t0;
            diag('error', `${method} ${target} failed (${ms}ms): ${err && err.message ? err.message : err}`);
            reject(err);
          }
        });
        window.AndroidBridge.httpRequestAsync(
          reqId,
          method,
          url,
          JSON.stringify(headers),
          bodyStr,
          timeoutMs || 60000
        );
      });
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 60000);
    try {
      const resp = await fetch(url, {
        method,
        headers,
        body: method === 'GET' ? undefined : bodyStr,
        signal: ctrl.signal
      });
      const text = await resp.text();
      const ms = Date.now() - t0;
      diag(resp.status >= 400 ? 'error' : 'info', `${method} ${target} -> HTTP ${resp.status} (${ms}ms)`);
      return { status: resp.status, body: text, error: '' };
    } catch (err) {
      const ms = Date.now() - t0;
      diag('error', `${method} ${target} failed (${ms}ms): ${err && err.message ? err.message : err}`);
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function discoverModels(aiConfig) {
    const { modelsUrl } = resolveEndpoints(aiConfig.baseUrl);
    const headers = buildHeaders(aiConfig.apiKey, aiConfig.customHeaders);
    const res = await httpRequest('GET', modelsUrl, headers, null, 25000);
    if (res.status < 200 || res.status >= 400) {
      throw new Error(`拉取模型失败 (HTTP ${res.status}): ${(res.body || res.error || '').slice(0, 160)}`);
    }
    let data;
    try {
      data = JSON.parse(res.body);
    } catch (e) {
      throw new Error('接口返回的不是有效 JSON: ' + (res.body || '').slice(0, 100));
    }
    const list = Array.isArray(data.data) ? data.data : (Array.isArray(data.models) ? data.models : []);
    const ids = list
      .map(m => (typeof m === 'string' ? m : (m.id || m.name || '')))
      .filter(Boolean)
      .map(s => s.replace(/^models\//, ''));
    return Array.from(new Set(ids)).sort();
  }

  async function testConnection(aiConfig) {
    const { chatUrl } = resolveEndpoints(aiConfig.baseUrl);
    if (!aiConfig.model || !aiConfig.model.trim()) {
      throw new Error('请先填写或拉取要使用的模型名称 (Model ID)');
    }
    const headers = buildHeaders(aiConfig.apiKey, aiConfig.customHeaders);
    const t0 = Date.now();
    const payload = {
      model: aiConfig.model.trim(),
      messages: [{ role: 'user', content: '请用一句话打个招呼（15字以内）' }],
      max_tokens: 60,
      temperature: 0.6,
      stream: false
    };
    const res = await httpRequest('POST', chatUrl, headers, payload, 30000);
    const ms = Date.now() - t0;
    if (res.status < 200 || res.status >= 400) {
      throw new Error(`HTTP ${res.status}: ${(res.body || res.error || '').slice(0, 200)}`);
    }
    const json = JSON.parse(res.body);
    const msg = (((json.choices || [])[0] || {}).message || {});
    const reply = (msg.content || msg.reasoning_content || '').trim();
    return { latencyMs: ms, preview: reply || '(连接成功，返回空文本)' };
  }

  function parseSseDataLine(trimmed, state, onProgress) {
    if (!trimmed || !trimmed.startsWith('data:')) return;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    try {
      const obj = JSON.parse(payload);
      const choice = (obj.choices && obj.choices[0]) || {};
      const delta = choice.delta || choice.message || {};
      if (delta.reasoning_content) {
        state.reasoning += delta.reasoning_content;
      }
      if (delta.content) {
        state.content += delta.content;
      }
      if (onProgress) onProgress(state.content, state.reasoning);
    } catch (_) {}
  }

  async function streamChatCompletion(aiConfig, messages, onProgress) {
    const { chatUrl } = resolveEndpoints(aiConfig.baseUrl);
    if (!aiConfig.model || !aiConfig.model.trim()) {
      throw new Error('尚未配置模型名称，请前往「设置 → 大模型配置」填写');
    }
    const headers = buildHeaders(aiConfig.apiKey, aiConfig.customHeaders);
    headers['Accept'] = aiConfig.stream ? 'text/event-stream' : 'application/json';

    const payload = {
      model: aiConfig.model.trim(),
      messages,
      temperature: Number(aiConfig.temperature ?? 0.75),
      stream: !!aiConfig.stream
    };
    if (aiConfig.maxTokens && Number(aiConfig.maxTokens) > 0) {
      payload.max_tokens = Number(aiConfig.maxTokens);
    }
    if (aiConfig.topP && Number(aiConfig.topP) > 0 && Number(aiConfig.topP) < 1) {
      payload.top_p = Number(aiConfig.topP);
    }

    // Non-streaming path
    if (!aiConfig.stream) {
      const res = await httpRequest('POST', chatUrl, headers, payload, 90000);
      if (res.status < 200 || res.status >= 400) {
        throw new Error(`请求失败 (HTTP ${res.status}): ${(res.body || res.error || '').slice(0, 240)}`);
      }
      const data = JSON.parse(res.body);
      const msg = (((data.choices || [])[0] || {}).message || {});
      const content = msg.content || '';
      const reasoning = msg.reasoning_content || '';
      if (onProgress) onProgress(content, reasoning);
      return { content, reasoning };
    }

    // Streaming path via Native Android Bridge
    if (hasNativeBridge()) {
      const reqId = 'stream_' + Date.now() + '_' + (seq++);
      return new Promise((resolve, reject) => {
        const st = {
          content: '',
          reasoning: '',
          aborted: false,
          t0: Date.now(),
          safeUrl: safeHost(chatUrl),
          resolve,
          reject,
          handleLine(line) {
            const trimmed = (line || '').trim();
            // If upstream returned a single non-SSE JSON body despite stream:true
            if (trimmed.startsWith('{') && trimmed.includes('"choices"')) {
              try {
                const obj = JSON.parse(trimmed);
                const msg = (((obj.choices || [])[0] || {}).message || {});
                if (msg.content) st.content += msg.content;
                if (msg.reasoning_content) st.reasoning += msg.reasoning_content;
                if (onProgress) onProgress(st.content, st.reasoning);
                return;
              } catch (_) {}
            }
            parseSseDataLine(trimmed, st, onProgress);
          }
        };
        pendingStreams.set(reqId, st);
        window.AndroidBridge.httpStreamAsync(
          reqId,
          chatUrl,
          JSON.stringify(headers),
          JSON.stringify(payload),
          120000
        );
      });
    }

    // Browser fetch streaming fallback
    const resp = await fetch(chatUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });
    if (!resp.ok) {
      const errTxt = await resp.text();
      throw new Error(`请求失败 (HTTP ${resp.status}): ${errTxt.slice(0, 240)}`);
    }
    const ctype = resp.headers.get('content-type') || '';
    if (!ctype.includes('event-stream') && !resp.body) {
      const data = await resp.json();
      const msg = (((data.choices || [])[0] || {}).message || {});
      return { content: msg.content || '', reasoning: msg.reasoning_content || '' };
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder('utf-8');
    const st = { content: '', reasoning: '' };
    let buffer = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        parseSseDataLine(line.trim(), st, onProgress);
      }
    }
    if (buffer.trim()) {
      if (buffer.trim().startsWith('{')) {
        try {
          const data = JSON.parse(buffer.trim());
          const msg = (((data.choices || [])[0] || {}).message || {});
          if (msg.content) st.content += msg.content;
        } catch (_) {}
      } else {
        parseSseDataLine(buffer.trim(), st, onProgress);
      }
    }
    return st;
  }

  function parseTaggedResponse(rawText, reasoningStream) {
    const text = rawText || '';
    let thought = (reasoningStream || '').trim();
    let working = text;

    // Extract <thought>...</thought> or <think>...</think>
    const thoughtRegex = /<(?:thought|think)\b[^>]*>([\s\S]*?)<\/(?:thought|think)>/gi;
    let m;
    while ((m = thoughtRegex.exec(text)) !== null) {
      const chunk = m[1].trim();
      if (chunk) thought = thought ? (thought + '\n' + chunk) : chunk;
    }
    working = working.replace(thoughtRegex, '');

    // Handle unclosed <thought> while streaming
    const openThought = working.match(/<(?:thought|think)\b[^>]*>([\s\S]*)$/i);
    if (openThought) {
      const partial = openThought[1].trim();
      if (partial) thought = thought ? (thought + '\n' + partial) : partial;
      working = working.slice(0, openThought.index);
    }

    // Extract <accounting>...</accounting>
    let accountingItems = [];
    const accRegex = /<accounting\b[^>]*>([\s\S]*?)<\/accounting>/i;
    const accMatch = working.match(accRegex);
    if (accMatch) {
      const rawJson = accMatch[1].trim().replace(/^```json\s*|```$/gi, '').trim();
      try {
        const parsed = JSON.parse(rawJson);
        accountingItems = Array.isArray(parsed) ? parsed : [parsed];
      } catch (_) {}
      working = working.replace(accRegex, '');
    }
    // Hide incomplete <accounting>... while streaming
    working = working.replace(/<accounting\b[^>]*>[\s\S]*$/i, '');

    // Extract <reply>...</reply> if present
    const replyMatch = working.match(/<reply\b[^>]*>([\s\S]*?)<\/reply>/i);
    let reply = '';
    if (replyMatch) {
      reply = replyMatch[1].trim();
    } else {
      const openReply = working.match(/<reply\b[^>]*>([\s\S]*)$/i);
      if (openReply) {
        reply = openReply[1].replace(/<\/reply>\s*$/i, '').trim();
      } else {
        reply = working.replace(/<\/?reply\b[^>]*>/gi, '').trim();
      }
    }

    return {
      thought,
      reply,
      accountingItems: accountingItems.filter(x => x && Number(x.amount) > 0)
    };
  }

  function buildLedgerSystemContext(appState) {
    const now = new Date();
    const todayStr = window.WARMA_DATA.fmtDate(now);
    const ym = todayStr.slice(0, 7);
    let monthExp = 0;
    let monthInc = 0;
    appState.transactions.forEach(t => {
      if ((t.date || '').startsWith(ym)) {
        if (t.type === 'expense') monthExp += Number(t.amount || 0);
        if (t.type === 'income') monthInc += Number(t.amount || 0);
      }
    });

    const accSummary = appState.accounts
      .map(a => `${a.name}(¥${Number(a.balance || 0).toFixed(2)})`)
      .join('、');
    const expCats = appState.categories.filter(c => c.type === 'expense').map(c => c.name).join('、');
    const incCats = appState.categories.filter(c => c.type === 'income').map(c => c.name).join('、');

    const recent = appState.transactions
      .slice()
      .sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')))
      .slice(0, 12)
      .map(t => {
        const cat = appState.categories.find(c => c.id === t.categoryId);
        const acc = appState.accounts.find(a => a.id === t.accountId);
        return `- ${t.date} [${t.type === 'income' ? '收入' : '支出'}] ${cat ? cat.name : '其他'} ¥${Number(t.amount).toFixed(2)} (${acc ? acc.name : '默认'})${t.note ? ' 备注:' + t.note : ''}`;
      })
      .join('\n');

    let ctx = (appState.companion.systemPrompt || window.WARMA_DATA.DEFAULT_WARMA_PROMPT) + '\n\n';
    ctx += `## 当前实时时间与用户信息\n- 当前日期：${todayStr}\n- 你对用户的称呼：${appState.companion.userNickname || '小伙伴'}\n- 你的名字：${appState.companion.name || '沃玛'}\n`;

    if (appState.ai.injectLedgerContext) {
      ctx += `\n## 实时账本快照（供你回答分析与自动记账匹配）\n`;
      ctx += `- 本月预算：¥${Number(appState.budget.monthly || 0).toFixed(2)}｜本月已支出：¥${monthExp.toFixed(2)}｜本月总收入：¥${monthInc.toFixed(2)}\n`;
      ctx += `- 现有账户：${accSummary}\n`;
      ctx += `- 可选支出分类：${expCats}\n`;
      ctx += `- 可选收入分类：${incCats}\n`;
      ctx += `- 最近账单记录：\n${recent || '(暂无记录)'}\n`;
    }
    return ctx;
  }

  return {
    resolveEndpoints,
    discoverModels,
    testConnection,
    streamChatCompletion,
    parseTaggedResponse,
    buildLedgerSystemContext,
    httpRequest
  };
})();
